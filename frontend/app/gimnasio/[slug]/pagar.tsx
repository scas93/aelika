"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { getStripe } from "@/lib/stripe";
import {
  api,
  dinero,
  fechaConAnio,
  TiendaGimnasioError,
  type InicioDePago,
  type ResultadoDePago,
  type VistaCompra,
} from "@/lib/gimnasio-tienda-api";
import { Atras, Aviso, BOTON, BOTON_PAGAR, BOTON_SECUNDARIO, Filas, Opcion, Pildora, Resultado, SUAVE, TITULO } from "./ui";

const mensajeDe = (e: unknown) => (e instanceof TiendaGimnasioError ? e.message : "Algo salió mal. Intenta de nuevo.");

const MSG_SIN_TARJETA = "Pago con tarjeta no disponible por ahora.";

/** Por qué no se puede comprar (cola llena, límite, prueba ya usada...), con su salida. */
function NoSePuede({ code, texto, onAtras }: { code?: string; texto: string; onAtras: () => void }) {
  const usada = code === "PRUEBA_YA_USADA";
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} a="Paquetes" />
      <Resultado
        icono={usada ? "info" : "alerta"}
        tono={usada ? "info" : "alerta"}
        titulo={
          usada
            ? "Ya usaste tu clase de prueba"
            : code === "TARJETA_NO_DISPONIBLE"
              ? "Pago con tarjeta no disponible por ahora"
              : code === "PRUEBA_NO_VALIDA"
                ? "No puedes comprar la clase de prueba"
                : "No se puede comprar este paquete"
        }
      >
        {usada
          ? "Solo hay una clase de prueba por teléfono."
          : code === "TARJETA_NO_DISPONIBLE"
            ? "El gimnasio no puede cobrar con tarjeta en este momento. Intenta más tarde o pregunta en recepción."
            : texto}
      </Resultado>
      {usada && (
        <Aviso tipo="info" titulo="Elige un paquete para seguir entrenando">
          {texto}
        </Aviso>
      )}
      <button type="button" className={BOTON} onClick={onAtras}>
        {usada ? "Ver paquetes" : "Ver otros paquetes"}
      </button>
    </div>
  );
}

// El formulario de Stripe con la letra, los colores y los radios de la tienda (tienda.css; el iframe no hereda sus variables).
const FUENTES = [{ cssSrc: "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&display=swap" }];
const APARIENCIA = {
  theme: "stripe" as const,
  variables: {
    fontFamily: "Figtree, system-ui, sans-serif",
    fontSizeBase: "16px",
    colorPrimary: "#0b0b14",
    colorText: "#0b0b14",
    colorTextPlaceholder: "#6b6b7b",
    colorDanger: "#b0215e",
    borderRadius: "12px",
  },
  rules: {
    ".Label": { fontWeight: "700", fontSize: "14px" },
    ".Input": { border: "1.5px solid #c9c9d6", boxShadow: "none", padding: "14px 16px" },
    ".Input:focus": { border: "1.5px solid #0b0b14", boxShadow: "none", outline: "2px solid #2f6bff" },
    ".Input--invalid": { border: "1.5px solid #b0215e", boxShadow: "none" },
  },
};

/**
 * «Tu compra»: qué pasaría con este paquete y cómo pagarlo. Con tarjeta (elegida de entrada) se crea el intento de pago; no es
 * una compra: el paquete se activa solo cuando Stripe confirma. En recepción la solicitud se crea hasta confirmarla aquí.
 */
export function Compra({
  slug,
  paqueteId,
  onAtras,
  onPedirEfectivo,
  onPagoEnviado,
  onError,
}: {
  slug: string;
  paqueteId: string;
  onAtras: () => void;
  onPedirEfectivo: (llave: string, precio: string) => Promise<void>;
  onPagoEnviado: (intentoId: string) => void;
  onError: (e: unknown) => void;
}) {
  const [vista, setVista] = useState<VistaCompra | null>(null);
  const [bloqueo, setBloqueo] = useState<{ code?: string; texto: string } | null>(null);
  const [metodo, setMetodo] = useState<"tarjeta" | "efectivo" | null>(null);
  const [pago, setPago] = useState<InicioDePago | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rechazo, setRechazo] = useState<string | null>(null);
  /** El intento de este formulario se canceló (se abrió la compra en otro lado o pasó su vigencia). */
  const [viejo, setViejo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  // Una llave por paquete y método: el doble toque no crea otro intento ni otra solicitud.
  const llaves = useRef({ tarjeta: crypto.randomUUID(), efectivo: crypto.randomUUID() });

  useEffect(() => {
    let activo = true;
    api.vistaDeCompra(slug, paqueteId).then(
      (v) => {
        if (!activo) return;
        setVista(v);
        setMetodo(v.metodos.tarjeta ? "tarjeta" : v.metodos.efectivo ? "efectivo" : null);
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
  }, [slug, paqueteId]);

  // Con tarjeta se crea el intento (y su formulario); cambiar a recepción lo deja sin pagar (caduca solo a las 2 horas).
  useEffect(() => {
    if (metodo !== "tarjeta" || pago || !vista) return;
    let activo = true;
    api.iniciarPago(slug, { paqueteId, precio: vista.paquete.precio, llave: llaves.current.tarjeta }).then(
      (p) => {
        if (!activo) return;
        if (p.estado !== "PENDIENTE") onPagoEnviado(p.id);
        else setPago(p);
      },
      (e: unknown) => {
        if (!activo) return;
        const sinTarjeta = e instanceof TiendaGimnasioError && e.code === "TARJETA_NO_DISPONIBLE" && vista.metodos.efectivo;
        if (e instanceof TiendaGimnasioError && e.status === 409 && !sinTarjeta) setBloqueo({ code: e.code, texto: e.message });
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
  }, [metodo, vista, pago]);

  // Abrir la compra en otra pestaña o equipo cancela el intento anterior: al volver a esta se avisa, sin esperar a que pague.
  const intentoId = pago?.id;
  const revisarIntento = useCallback(async () => {
    if (!intentoId) return false;
    try {
      const r = await api.estadoDePago(slug, intentoId);
      if (r.estado === "CANCELADO") setViejo(true);
      return r.estado === "CANCELADO";
    } catch {
      return false;
    }
  }, [slug, intentoId]);
  useEffect(() => {
    if (!intentoId) return;
    const alVolver = () => {
      if (document.visibilityState === "visible") void revisarIntento();
    };
    window.addEventListener("focus", alVolver);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.removeEventListener("focus", alVolver);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [intentoId, revisarIntento]);

  if (bloqueo) return <NoSePuede code={bloqueo.code} texto={bloqueo.texto} onAtras={onAtras} />;
  if (!vista) return <p className={SUAVE}>Cargando…</p>;

  const p = vista.paquete;
  const dosMetodos = vista.metodos.tarjeta && vista.metodos.efectivo;
  const inicio = vista.empiezaEl ? `el ${fechaConAnio(vista.empiezaEl)}` : "cuando termine tu paquete actual";

  async function pedirEnRecepcion() {
    setEnviando(true);
    setError(null);
    try {
      await onPedirEfectivo(llaves.current.efectivo, p.precio);
    } catch (e) {
      setError(mensajeDe(e));
      setEnviando(false);
    }
  }

  function cargarDeNuevo() {
    llaves.current.tarjeta = crypto.randomUUID();
    setViejo(false);
    setRechazo(null);
    setPago(null);
  }

  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} a="Paquetes" />
      <h1 className={TITULO}>Tu compra</h1>
      <p className={SUAVE}>
        {dosMetodos
          ? "Elige cómo quieres pagar."
          : vista.metodos.tarjeta
            ? "Este paquete se paga con tarjeta. No guardamos tu tarjeta."
            : "Este paquete se paga en recepción."}
      </p>
      {rechazo && (
        <div className="scroll-mt-20" ref={(el) => el?.scrollIntoView?.({ block: "nearest" })}>
          <Aviso tipo="error" role="alert" titulo="No pudimos cobrar tu tarjeta">
            {rechazo} No se hizo ningún cargo.
          </Aviso>
        </div>
      )}
      {vista.tarjetaNoDisponible && <Aviso tipo="alerta">{MSG_SIN_TARJETA}</Aviso>}
      {vista.enCola && (
        <Aviso tipo="info" titulo="Tu compra queda En cola">
          Mientras tanto sigues usando tu paquete actual.
        </Aviso>
      )}
      <Filas
        filas={[
          ["Paquete", p.nombre],
          ["Clases", p.clases === null ? "Ilimitadas" : String(p.clases)],
          [
            "Se activa",
            vista.enCola ? `En cola · empieza ${inicio}` : metodo === "efectivo" ? "Cuando recepción confirme tu pago" : "Hoy, al pagar",
          ],
          ["Vigencia", `${p.vigenciaDias} días desde que se activa`],
          ["Total", `${dinero(p.precio)} MXN`],
        ]}
      />
      {dosMetodos && (
        <div role="radiogroup" aria-label="Método de pago" className="flex flex-col gap-3">
          <Opcion marcada={metodo === "tarjeta"} onClick={() => setMetodo("tarjeta")} titulo="Pagar con tarjeta" detalle="Se activa al pagar" />
          <Opcion
            marcada={metodo === "efectivo"}
            onClick={() => setMetodo("efectivo")}
            titulo="Pagar en recepción"
            detalle="Se activa cuando recepción confirme tu pago"
          />
        </div>
      )}
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      )}
      {metodo === "tarjeta" && !pago && !error && <p className={SUAVE}>Preparando el pago…</p>}
      {metodo === "tarjeta" && viejo && (
        <>
          <Aviso tipo="alerta" role="alert" titulo="Este formulario ya no sirve">
            Abriste esta compra en otro lado o pasó demasiado tiempo. No se hizo ningún cargo.
          </Aviso>
          <button type="button" className={BOTON} onClick={cargarDeNuevo}>
            Cargar el pago de nuevo
          </button>
        </>
      )}
      {metodo === "tarjeta" && !viejo && pago?.clientSecret && (
        <Elements
          key={pago.id}
          stripe={getStripe()}
          options={{ clientSecret: pago.clientSecret, locale: "es-419", appearance: APARIENCIA, fonts: FUENTES }}
        >
          <FormaDeTarjeta
            total={p.precio}
            intentoId={pago.id}
            onEnviado={onPagoEnviado}
            onRechazo={async (motivo) => {
              // Si el intento ya estaba cancelado, no es que la tarjeta fallara.
              if (motivo && (await revisarIntento())) setRechazo(null);
              else setRechazo(motivo);
            }}
          />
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
function FormaDeTarjeta({
  total,
  intentoId,
  onEnviado,
  onRechazo,
}: {
  total: string;
  intentoId: string;
  onEnviado: (id: string) => void;
  onRechazo: (motivo: string | null) => Promise<void>;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [pagando, setPagando] = useState(false);

  async function pagar(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setPagando(true);
    await onRechazo(null);
    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: window.location.href },
      redirect: "if_required",
    });
    if (error) {
      await onRechazo(error.message ?? "Revisa los datos o prueba con otra tarjeta.");
      setPagando(false);
      return;
    }
    // «succeeded» o «processing»: el paquete se activa cuando Stripe confirma; la pantalla siguiente lo espera.
    if (paymentIntent?.status === "succeeded" || paymentIntent?.status === "processing") onEnviado(intentoId);
    else {
      await onRechazo("No pudimos completar el pago.");
      setPagando(false);
    }
  }

  return (
    <form onSubmit={pagar} className="flex flex-col gap-3">
      <PaymentElement />
      <button type="submit" disabled={!stripe || pagando} className={BOTON_PAGAR}>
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
        <Resultado icono="reloj" tono="neutro" titulo="Verificando tu pago">
          {agotado
            ? "Tu banco todavía no nos confirma el pago. No lo repitas: si se cobró, tu paquete se activa solo en unos minutos."
            : "Estamos esperando la confirmación de tu pago. Tarda unos segundos."}
        </Resultado>
        {r && (
          <Filas
            filas={[
              ["Paquete", r.paquete],
              ["Total", `${dinero(r.total)} MXN`],
              ["Estado", <Pildora key="e" tono="neutro">Verificando</Pildora>],
            ]}
          />
        )}
        {fallo && <Aviso tipo="alerta">{fallo}</Aviso>}
        {agotado ? (
          <button type="button" className={BOTON} onClick={onInicio}>
            Ir al inicio
          </button>
        ) : (
          <Aviso tipo="info" titulo="No cierres esta pantalla ni vuelvas a pagar">
            Cuando se confirme, tu paquete se activa y te lo mostramos aquí. Si tarda más de lo normal, pregunta en recepción.
          </Aviso>
        )}
      </div>
    );

  if (r.estado === "REEMBOLSADO")
    return (
      <div className="flex flex-col gap-3">
        <Resultado icono="info" tono="info" titulo="Te reembolsamos tu pago">
          {r.mensaje}
        </Resultado>
        <Filas
          filas={[
            ["Paquete", r.paquete],
            ["Monto reembolsado", `${dinero(r.total)} MXN`],
          ]}
        />
        <Aviso tipo="info" titulo="El dinero regresa a tu tarjeta en unos días">
          Si tienes dudas, pregunta en recepción.
        </Aviso>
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
        <Resultado icono="alerta" tono="alerta" titulo="Este intento de pago ya no está vigente">
          No se hizo ningún cargo. Puedes volver a intentarlo cuando quieras.
        </Resultado>
        <button type="button" className={BOTON} onClick={onPaquetes}>
          Ver paquetes
        </button>
      </div>
    );

  const c = r.compra;
  if (c?.enCola)
    return (
      <div className="flex flex-col gap-3">
        <Resultado icono="exito" tono="exito" titulo="Pago recibido">
          Tu paquete queda En cola.
        </Resultado>
        <Filas
          filas={[
            ["Paquete", r.paquete],
            ["Estado", <Pildora key="e" tono="marca">En cola</Pildora>],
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
      <Resultado icono="exito" tono="exito" titulo="Pago recibido">
        {r.esPrueba ? "Tu clase de prueba está lista para reservar." : "Tu paquete ya está activo."}
      </Resultado>
      <Filas
        filas={[
          ["Paquete", r.paquete],
          ["Clases", c?.clases == null ? "Ilimitadas" : String(c.clases)],
          ["Vence", c?.venceEl ? fechaConAnio(c.venceEl) : "—"],
          ["Total", `${dinero(r.total)} MXN`],
        ]}
      />
      <button type="button" className={BOTON} onClick={onReservar}>
        {r.esPrueba ? "Reservar mi clase" : "Reservar mi primera clase"}
      </button>
      <button type="button" className={BOTON_SECUNDARIO} onClick={onInicio}>
        Ir al inicio
      </button>
    </div>
  );
}
