"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchCobro, guardarCobro, type CobroAlta } from "@/lib/api";
import { estadoStripe, useConexionStripe, type EstadoStripe } from "@/lib/use-conexion-stripe";
import Aviso from "./aviso";
import Casilla from "./casilla";
import { errorDeAlta, type ErrorAlta } from "./errores";
import MarcoAlta from "./marco";
import { BotonAlta } from "./ui";

interface Eleccion {
  efectivo: boolean;
  tarjeta: boolean;
}

// Lo marcado sin guardar sobrevive a la ida y vuelta a Stripe (y a cerrar la pestaña a la mitad).
const llave = (correo: string) => `aelika_alta_cobro:${correo}`;
function leerBorrador(correo: string): Eleccion | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(llave(correo)) ?? "null") as Eleccion | null;
  } catch {
    return null;
  }
}

const PILL: Record<EstadoStripe, { texto: string; clase: string }> = {
  sin_conectar: { texto: "Sin conectar", clase: "bg-alta-sunken text-alta-ink-body" },
  pendiente: { texto: "Pendiente", clase: "bg-alta-violet-tint text-alta-violet-text" },
  conectado: { texto: "Conectado", clase: "bg-alta-sunken text-alta-success" },
};

/** Paso 6: efectivo y tarjeta. Queda al menos un método activo; se puede seguir sin conectar Stripe. */
export default function PasoCobro({ token, correo, onListo, onAtras }: { token: string; correo: string; onListo: () => void; onAtras: () => void }) {
  const [datos, setDatos] = useState<CobroAlta | null>(null);
  const [eleccion, setEleccion] = useState<Eleccion | null>(null);
  const [errorCarga, setErrorCarga] = useState<ErrorAlta | null>(null);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [intentado, setIntentado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const c = await fetchCobro(token);
      // Ya se terminó el alta (en otra pestaña o equipo): no se repite.
      if (c.pasoAlta == null) return onListo();
      setErrorCarga(null);
      setEleccion((actual) => actual ?? leerBorrador(correo) ?? { efectivo: c.aceptaEfectivo, tarjeta: c.stripeCuenta && c.aceptaTarjeta });
      setDatos(c);
    } catch (err) {
      setErrorCarga(errorDeAlta(err));
    }
  }, [token, correo, onListo]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const stripe = useConexionStripe(
    token,
    "alta",
    datos ? { cuenta: datos.stripeCuenta, chargesEnabled: datos.chargesEnabled, payoutsEnabled: datos.payoutsEnabled } : null,
  );

  const comun = { paso: 6 as const, correo, titulo: "Elige cómo te pagan", secundario: { texto: "Atrás", onClick: onAtras } };

  if (!datos || !eleccion || !stripe.cuenta) {
    return (
      <MarcoAlta
        {...comun}
        descripcion={errorCarga ? "Tu negocio ya está creado. Falta cargar este paso." : "Cargando tu negocio..."}
        tituloError="No pudimos cargar tu negocio"
        error={errorCarga}
        onReintentar={() => void cargar()}
        continuar={null}
        onSubmit={() => undefined}
      />
    );
  }

  const estado = estadoStripe(stripe.cuenta);
  const disponible = datos.stripeDisponible && !stripe.noDisponible;
  const tarjetaActiva = eleccion.tarjeta && estado === "conectado";
  const sinMetodo = !eleccion.efectivo && !tarjetaActiva;
  const sinDepositos = estado === "conectado" && !stripe.cuenta.payoutsEnabled;

  function elegir(parte: Partial<Eleccion>) {
    const nueva = { ...eleccion!, ...parte };
    setEleccion(nueva);
    localStorage.setItem(llave(correo), JSON.stringify(nueva));
  }

  function conectar() {
    // Conectar es querer cobrar con tarjeta: se guarda antes de salir hacia Stripe.
    elegir({ tarjeta: true });
    void stripe.conectar();
  }

  async function continuar(e: Eleccion) {
    setIntentado(true);
    setError(null);
    if (sinMetodo) return;
    setEnviando(true);
    try {
      await guardarCobro(token, { aceptaEfectivo: e.efectivo, aceptaTarjeta: e.tarjeta });
      localStorage.removeItem(llave(correo));
      onListo();
    } catch (err) {
      setError(errorDeAlta(err));
      setEnviando(false);
    }
  }

  const nota = stripe.consultando
    ? "Estamos confirmando tu conexión con Stripe."
    : estado === "pendiente"
      ? "Stripe todavía necesita datos tuyos o los está revisando. Tu tienda mostrará la tarjeta cuando habilite los cobros."
      : sinDepositos
        ? "Ya puedes cobrar, pero Stripe aún no habilita los depósitos a tu banco. Completa tus datos para recibir tu dinero."
        : estado === "conectado"
          ? eleccion.tarjeta
            ? "Tu tienda puede cobrar con tarjeta."
            : "Tu tienda no ofrece tarjeta. Marca la casilla para ofrecerla."
          : eleccion.tarjeta
            ? "La tarjeta aparecerá en tu tienda cuando conectes Stripe."
            : null;

  return (
    <MarcoAlta
      {...comun}
      descripcion="Empieza con pago al recoger y activa el pago en línea cuando estés listo."
      error={error}
      enviando={enviando}
      onSubmit={() => void continuar(eleccion)}
    >
      <Casilla nombre="Pago al recoger" ayuda="Tu cliente paga cuando recoge su pedido." marcada={eleccion.efectivo} onChange={(efectivo) => elegir({ efectivo })} />

      <div className="flex flex-col gap-2">
        <Casilla
          nombre="Pago en línea con Stripe"
          ayuda="Tu cliente paga con tarjeta al hacer su pedido."
          marcada={eleccion.tarjeta}
          onChange={(tarjeta) => elegir({ tarjeta })}
        />
        {disponible && (
          <div className="flex flex-col gap-2 pl-9">
            <div className="flex flex-wrap items-center gap-4">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${PILL[estado].clase}`}>{stripe.consultando ? "Consultando" : PILL[estado].texto}</span>
              {(estado !== "conectado" || sinDepositos) && (
                <BotonAlta type="button" variante="secundario" onClick={conectar} disabled={stripe.abriendo} className="min-h-10! flex-none! px-4! text-sm!">
                  {stripe.abriendo ? "Abriendo Stripe..." : estado === "sin_conectar" ? "Conectar Stripe" : "Continuar en Stripe"}
                </BotonAlta>
              )}
              {estado === "pendiente" && (
                <button type="button" onClick={() => void stripe.consultar()} disabled={stripe.consultando} className="min-h-10 text-sm font-bold underline">
                  Actualizar estado
                </button>
              )}
            </div>
            {nota && <p className="text-[13px] leading-normal text-alta-ink-muted">{nota}</p>}
          </div>
        )}
      </div>

      {!disponible && (
        <Aviso tono="info" titulo="El pago en línea no está disponible por ahora">
          Puedes continuar con pago al recoger y conectar Stripe después.
        </Aviso>
      )}
      {disponible && stripe.regreso === "expirado" && estado !== "conectado" && !stripe.fallo && (
        <Aviso tono="error" titulo="El enlace de Stripe venció" accion={{ texto: "Intentar de nuevo", onClick: conectar }}>
          No perdiste nada. Vuelve a intentarlo.
        </Aviso>
      )}
      {stripe.fallo && (
        <Aviso
          tono="error"
          titulo={stripe.fallo.donde === "abrir" ? "No pudimos abrir Stripe" : "No pudimos confirmar tu conexión con Stripe"}
          accion={{ texto: "Reintentar", onClick: stripe.fallo.donde === "abrir" ? conectar : () => void stripe.consultar() }}
        >
          {stripe.fallo.mensaje}
        </Aviso>
      )}
      {intentado && sinMetodo ? (
        <Aviso tono="error" titulo="Deja al menos un método de pago">
          Enciende pago al recoger, o conecta Stripe y espera a que habilite tus cobros.
        </Aviso>
      ) : (
        disponible &&
        estado !== "conectado" && (
          <Aviso tono="info" titulo="Puedes publicar solo con pago al recoger">
            Conecta Stripe cuando quieras desde tu panel.
          </Aviso>
        )
      )}
    </MarcoAlta>
  );
}
