"use client";

import { useEffect, useRef, useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { getStripe } from "@/lib/stripe";
import {
  api,
  dinero,
  fechaConAnio,
  TiendaGimnasioError,
  type InicioDePago,
  type PaqueteTienda,
  type ResultadoDePago,
  type VistaCompra,
} from "@/lib/gimnasio-tienda-api";
import { AVISO, Atras, BOTON, BOTON_SECUNDARIO, ERROR, EXITO, SUAVE, TARJETA } from "./comunes";

const mensajeDe = (e: unknown) => (e instanceof TiendaGimnasioError ? e.message : "Algo salió mal. Intenta de nuevo.");

const MSG_SIN_TARJETA = "Pago con tarjeta no disponible por ahora.";

function Filas({ filas }: { filas: [string, string][] }) {
  return (
    <dl className={`${TARJETA} flex flex-col gap-2`}>
      {filas.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3">
          <dt className={SUAVE}>{k}</dt>
          <dd className="text-right text-sm font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** El mensaje de un 409 que impide comprar (cola llena, límite, prueba ya usada...) con su salida. */
function NoSePuede({ titulo, texto, onAtras }: { titulo: string; texto: string; onAtras: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className="text-2xl font-extrabold">{titulo}</h1>
      <p className={AVISO}>{texto}</p>
      <button type="button" className={BOTON} onClick={onAtras}>
        Ver otros paquetes
      </button>
    </div>
  );
}

/**
 * «Tu compra»: qué pasaría con este paquete y cómo pagarlo. Con tarjeta se crea el intento de pago al elegirla (no es una compra:
 * el paquete se activa solo cuando Stripe confirma). En efectivo se pide para pagarlo en recepción, como antes.
 */
export function Compra({
  slug,
  paquete,
  onAtras,
  onPedirEfectivo,
  onPagoEnviado,
  onError,
}: {
  slug: string;
  paquete: PaqueteTienda;
  onAtras: () => void;
  onPedirEfectivo: (llave: string) => Promise<void>;
  onPagoEnviado: (intentoId: string) => void;
  onError: (e: unknown) => void;
}) {
  const [vista, setVista] = useState<VistaCompra | null>(null);
  const [bloqueo, setBloqueo] = useState<{ code?: string; texto: string } | null>(null);
  const [metodo, setMetodo] = useState<"tarjeta" | "efectivo" | null>(null);
  const [pago, setPago] = useState<InicioDePago | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Una llave por paquete y método: el doble toque no crea otro intento ni otra solicitud.
  const llaves = useRef({ tarjeta: crypto.randomUUID(), efectivo: crypto.randomUUID() });

  useEffect(() => {
    let activo = true;
    api.vistaDeCompra(slug, paquete.id).then(
      (v) => {
        if (!activo) return;
        setVista(v);
        if (v.metodos.tarjeta && !v.metodos.efectivo) setMetodo("tarjeta");
        else if (v.metodos.efectivo && !v.metodos.tarjeta) setMetodo("efectivo");
      },
      (e: unknown) => {
        if (!activo) return;
        if (e instanceof TiendaGimnasioError && e.status === 409) setBloqueo({ code: e.code, texto: e.message });
        else {
          setBloqueo({ texto: mensajeDe(e) });
          onError(e);
        }
      },
    );
    return () => {
      activo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir la pantalla
  }, [slug, paquete.id]);

  // Elegir tarjeta crea el intento (y su formulario); cambiar a recepción lo deja sin pagar (caduca solo a las 2 horas).
  useEffect(() => {
    if (metodo !== "tarjeta" || pago || !vista) return;
    let activo = true;
    api.iniciarPago(slug, { paqueteId: paquete.id, precio: vista.paquete.precio, llave: llaves.current.tarjeta }).then(
      (p) => {
        if (!activo) return;
        if (p.estado !== "PENDIENTE") onPagoEnviado(p.id);
        else setPago(p);
      },
      (e: unknown) => {
        if (!activo) return;
        if (e instanceof TiendaGimnasioError && e.status === 409) setBloqueo({ code: e.code, texto: e.message });
        else {
          setError(mensajeDe(e));
          setMetodo(null);
          onError(e);
        }
      },
    );
    return () => {
      activo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el intento se crea una vez por paquete
  }, [metodo, vista]);

  if (bloqueo)
    return (
      <NoSePuede
        titulo={
          bloqueo.code === "PRUEBA_YA_USADA" || bloqueo.code === "PRUEBA_NO_VALIDA"
            ? "Tu clase de prueba ya fue usada"
            : bloqueo.code === "TARJETA_NO_DISPONIBLE"
              ? MSG_SIN_TARJETA
              : "No se puede comprar este paquete"
        }
        texto={bloqueo.texto}
        onAtras={onAtras}
      />
    );
  if (!vista) return <p className={SUAVE}>Cargando…</p>;

  const p = vista.paquete;
  const filas: [string, string][] = [
    ["Paquete", p.nombre],
    ["Clases", p.clases === null ? "Ilimitadas" : String(p.clases)],
    [
      "Se activa",
      vista.enCola
        ? `En cola · empieza ${vista.empiezaEl ? `el ${fechaConAnio(vista.empiezaEl)}` : "cuando termine tu paquete actual"}`
        : metodo === "efectivo"
          ? "Cuando recepción confirme tu pago"
          : "Hoy, al pagar",
    ],
    ["Vigencia", `${p.vigenciaDias} días desde que se activa`],
    ["Total", `${dinero(p.precio)} MXN`],
  ];
  const dosMetodos = vista.metodos.tarjeta && vista.metodos.efectivo;

  async function pedirEnRecepcion() {
    setEnviando(true);
    setError(null);
    try {
      await onPedirEfectivo(llaves.current.efectivo);
    } catch (e) {
      setError(mensajeDe(e));
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className="text-2xl font-extrabold">Tu compra</h1>
      <p className={SUAVE}>
        {p.esPrueba
          ? "Este paquete se paga con tarjeta. No guardamos tu tarjeta."
          : dosMetodos
            ? "Elige cómo quieres pagar."
            : vista.metodos.tarjeta
              ? "Este paquete se paga con tarjeta. No guardamos tu tarjeta."
              : "Este paquete se paga en recepción."}
      </p>
      {vista.tarjetaNoDisponible && <p className={AVISO}>{MSG_SIN_TARJETA}</p>}
      {vista.enCola && (
        <p className={AVISO}>
          <strong>Tu compra queda En cola.</strong> Mientras tanto sigues usando tu paquete actual.
        </p>
      )}
      <Filas filas={filas} />
      {dosMetodos && (
        <div role="radiogroup" aria-label="Método de pago" className="flex flex-col gap-2">
          {(
            [
              ["tarjeta", "Pagar con tarjeta", "Se activa al pagar"],
              ["efectivo", "Pagar en recepción", "Se activa cuando recepción confirme tu pago"],
            ] as const
          ).map(([id, titulo, detalle]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={metodo === id}
              onClick={() => setMetodo(id)}
              className={`${TARJETA} flex flex-col items-start text-left ${metodo === id ? "!border-marca ring-2 ring-marca" : ""}`}
            >
              <span className="font-semibold">{titulo}</span>
              <span className={SUAVE}>{detalle}</span>
            </button>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className={ERROR}>
          {error}
        </p>
      )}
      {metodo === "tarjeta" && !pago && !error && <p className={SUAVE}>Preparando el pago…</p>}
      {metodo === "tarjeta" && pago?.clientSecret && (
        <Elements stripe={getStripe()} options={{ clientSecret: pago.clientSecret }}>
          <FormaDeTarjeta total={p.precio} intentoId={pago.id} onEnviado={onPagoEnviado} />
        </Elements>
      )}
      {metodo === "efectivo" && (
        <button type="button" className={BOTON} disabled={enviando} onClick={() => void pedirEnRecepcion()}>
          Pedir para pagar en recepción
        </button>
      )}
    </div>
  );
}

/** El formulario de Stripe. Un rechazo se queda aquí (se puede probar otra tarjeta); lo demás pasa a verificar el pago. */
function FormaDeTarjeta({ total, intentoId, onEnviado }: { total: string; intentoId: string; onEnviado: (id: string) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [pagando, setPagando] = useState(false);
  const [rechazo, setRechazo] = useState<string | null>(null);

  async function pagar(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setPagando(true);
    setRechazo(null);
    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: window.location.href },
      redirect: "if_required",
    });
    if (error) {
      setRechazo(error.message ?? "Revisa los datos o prueba con otra tarjeta.");
      setPagando(false);
      return;
    }
    // «succeeded» o «processing»: el paquete se activa cuando Stripe confirma; la pantalla siguiente lo espera.
    if (paymentIntent?.status === "succeeded" || paymentIntent?.status === "processing") onEnviado(intentoId);
    else {
      setRechazo("No pudimos completar el pago. No se hizo ningún cargo; intenta de nuevo.");
      setPagando(false);
    }
  }

  return (
    <form onSubmit={pagar} className="flex flex-col gap-3">
      {rechazo && (
        <div role="alert" className={ERROR}>
          <p className="font-semibold">No pudimos cobrar tu tarjeta</p>
          <p>{rechazo}</p>
          <p>No se hizo ningún cargo.</p>
        </div>
      )}
      <PaymentElement />
      <button type="submit" disabled={!stripe || pagando} className={BOTON}>
        {pagando ? "Procesando…" : `Pagar ${dinero(total)}`}
      </button>
      <p className={`${SUAVE} text-center`}>Pago seguro con Stripe.</p>
    </form>
  );
}

const ESPERA_MS = 2000;
const INTENTOS_MAX = 30;

/**
 * «Verificando tu pago» y su resultado: pago recibido (activo o en cola), reembolsado o cancelado. Pregunta a la API cada 2
 * segundos hasta 1 minuto; no se vuelve a cobrar nada desde aquí.
 */
export function ResultadoDePagoPantalla({
  slug,
  intentoId,
  onInicio,
  onReservar,
  onPaquetes,
}: {
  slug: string;
  intentoId: string;
  onInicio: () => void;
  onReservar: () => void;
  onPaquetes: () => void;
}) {
  const [r, setR] = useState<ResultadoDePago | null>(null);
  const [agotado, setAgotado] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    let n = 0;
    let t: ReturnType<typeof setTimeout>;
    const preguntar = async () => {
      try {
        const nuevo = await api.estadoDePago(slug, intentoId);
        if (!activo) return;
        setR(nuevo);
        setFallo(null);
        if (nuevo.estado !== "PENDIENTE" && nuevo.estado !== "REEMBOLSANDO") return;
      } catch (e) {
        if (!activo) return;
        setFallo(mensajeDe(e));
      }
      n += 1;
      if (n >= INTENTOS_MAX) setAgotado(true);
      else t = setTimeout(() => void preguntar(), ESPERA_MS);
    };
    void preguntar();
    return () => {
      activo = false;
      clearTimeout(t);
    };
  }, [slug, intentoId]);

  if (!r || r.estado === "PENDIENTE" || r.estado === "REEMBOLSANDO")
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-extrabold">Verificando tu pago</h1>
        <p className={SUAVE}>
          {agotado
            ? "Tu banco todavía no nos confirma el pago. No lo repitas: si se cobró, tu paquete se activa solo en unos minutos."
            : "Estamos confirmando tu pago con el banco. No cierres esta pantalla."}
        </p>
        {fallo && <p className={AVISO}>{fallo}</p>}
        {agotado && (
          <button type="button" className={BOTON} onClick={onInicio}>
            Ir al inicio
          </button>
        )}
      </div>
    );

  if (r.estado === "REEMBOLSADO")
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-extrabold">Te reembolsamos tu pago</h1>
        <p className={AVISO}>{r.mensaje}</p>
        <Filas filas={[["Paquete", r.paquete], ["Reembolsado", `${dinero(r.total)} MXN`]]} />
        <p className={SUAVE}>Verás el dinero de vuelta en tu tarjeta en unos días. Si tienes dudas, pregunta en recepción.</p>
        <button type="button" className={BOTON} onClick={onPaquetes}>
          Ver paquetes
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onInicio}>
          Ir al inicio
        </button>
      </div>
    );

  if (r.estado === "CANCELADO")
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-extrabold">Este intento de pago ya no está vigente</h1>
        <p className={AVISO}>No se hizo ningún cargo. Puedes volver a intentarlo cuando quieras.</p>
        <button type="button" className={BOTON} onClick={onPaquetes}>
          Ver paquetes
        </button>
      </div>
    );

  const c = r.compra;
  if (c?.enCola)
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-extrabold">Pago recibido</h1>
        <p className={EXITO}>Tu paquete queda En cola.</p>
        <Filas
          filas={[
            ["Paquete", r.paquete],
            ["Estado", "En cola"],
            ["Empieza", c.empiezaEl ? fechaConAnio(c.empiezaEl) : "Cuando termine tu paquete actual"],
            ["Total", `${dinero(r.total)} MXN`],
          ]}
        />
        <button type="button" className={BOTON} onClick={onInicio}>
          Ir al inicio
        </button>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold">Pago recibido</h1>
      <p className={EXITO}>Tu paquete ya está activo.</p>
      <Filas
        filas={[
          ["Paquete", r.paquete],
          ["Clases", c?.clases == null ? "Ilimitadas" : String(c.clases)],
          ["Vence", c?.venceEl ? fechaConAnio(c.venceEl) : "—"],
          ["Total", `${dinero(r.total)} MXN`],
        ]}
      />
      <button type="button" className={BOTON} onClick={onReservar}>
        Reservar mi primera clase
      </button>
      <button type="button" className={BOTON_SECUNDARIO} onClick={onInicio}>
        Ir al inicio
      </button>
    </div>
  );
}
