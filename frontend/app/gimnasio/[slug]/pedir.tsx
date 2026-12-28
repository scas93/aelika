"use client";

import { useState } from "react";
import {
  api,
  dinero,
  fechaConAnio,
  TiendaGimnasioError,
  type PaqueteTienda,
  type Socio,
  type SolicitudSocio,
} from "@/lib/gimnasio-tienda-api";
import { Atras, Aviso, BOTON, BOTON_SECUNDARIO, Filas, Opcion, Pildora, SUAVE, TARJETA, TITULO, type TonoPildora } from "./ui";
import { vigenciaComun } from "./comunes";

const mensajeDe = (e: unknown) => (e instanceof TiendaGimnasioError ? e.message : "Algo salió mal. Intenta de nuevo.");

/** Lo pedido: nombre y estado arriba, total y fecha debajo. */
function Resumen({ s, chip, fecha }: { s: SolicitudSocio; chip: [string, TonoPildora]; fecha: [string, string] }) {
  return (
    <div className={`${TARJETA} !pb-1`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold">{s.paquete}</span>
        <Pildora tono={chip[1]}>{chip[0]}</Pildora>
      </div>
      <dl className="gym-filas !p-0">
        <div>
          <dt>Total</dt>
          <dd>{dinero(s.precio)}</dd>
        </div>
        <div>
          <dt>{fecha[0]}</dt>
          <dd>{fecha[1]}</dd>
        </div>
      </dl>
    </div>
  );
}

const PENDIENTE: [string, TonoPildora] = ["Pendiente de pago", "neutro"];
const antesDel = (s: SolicitudSocio): [string, string] => ["Págalo a más tardar el", fechaConAnio(s.pagarAntesDel)];

/** «Cancelar solicitud», siempre con confirmación. */
function CancelarSolicitud({
  slug,
  solicitud,
  onCancelada,
  onError,
}: {
  slug: string;
  solicitud: SolicitudSocio;
  onCancelada: () => Promise<void>;
  onError: (e: unknown) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancelar() {
    setEnviando(true);
    setError(null);
    try {
      await api.cancelarSolicitud(slug, solicitud.id);
      await onCancelada();
    } catch (e) {
      setError(mensajeDe(e));
      onError(e);
    } finally {
      setAbierto(false);
      setEnviando(false);
    }
  }

  return (
    <>
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      )}
      <button type="button" className={BOTON_SECUNDARIO} onClick={() => setAbierto(true)}>
        Cancelar solicitud
      </button>
      {abierto && (
        <div role="dialog" aria-modal="true" aria-label="Cancelar solicitud" className="fixed inset-0 z-10 flex items-end justify-center bg-black/50">
          <div className="gym-hoja">
            <div className="flex items-center justify-between gap-3">
              <h2 className="gym-titulo">¿Cancelar tu solicitud?</h2>
              <button type="button" aria-label="Cerrar" onClick={() => setAbierto(false)} className="gym-avatar cursor-pointer !text-lg">
                ×
              </button>
            </div>
            <p className={SUAVE}>
              {solicitud.paquete}, {dinero(solicitud.precio)}. No se hizo ningún cobro. Podrás pedir un paquete cuando quieras.
            </p>
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setAbierto(false)}>
              Mantener solicitud
            </button>
            <button type="button" className={BOTON} disabled={enviando} onClick={() => void cancelar()}>
              Sí, cancelar solicitud
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** Lo que pidió, en el inicio: pendiente de pago o caducada. */
export function TarjetaSolicitud({
  slug,
  socio,
  onCambiar,
  onPedirDeNuevo,
  onCancelada,
  onError,
}: {
  slug: string;
  socio: Socio;
  onCambiar: () => void;
  onPedirDeNuevo: (paqueteId: string) => void;
  onCancelada: () => Promise<void>;
  onError: (e: unknown) => void;
}) {
  const s = socio.solicitud;
  if (!s) return null;
  if (s.estado === "CADUCADA")
    return (
      <div className="flex flex-col gap-3">
        <Resumen s={s} chip={["Caducada", "rosa"]} fecha={["Caducó el", fechaConAnio(s.pagarAntesDel)]} />
        <Aviso tipo="alerta" titulo="Tu solicitud caducó">
          No se hizo ningún cobro. Si todavía quieres este paquete, pídelo de nuevo.
        </Aviso>
        <button type="button" className={BOTON} onClick={() => onPedirDeNuevo(s.paqueteId)}>
          Pedir de nuevo
        </button>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <Resumen s={s} chip={PENDIENTE} fecha={antesDel(s)} />
      <Aviso tipo="info" titulo={`Págalo en recepción a más tardar el ${fechaConAnio(s.pagarAntesDel)}`}>
        Recepción confirma tu pago y tu paquete se activa en ese momento.{" "}
        {socio.puedeReservar ? "Mientras tanto sigues reservando con tu paquete actual." : "Hasta entonces no puedes reservar clases."}
      </Aviso>
      <button type="button" className={BOTON_SECUNDARIO} onClick={onCambiar}>
        Cambiar paquete
      </button>
      <CancelarSolicitud slug={slug} solicitud={s} onCancelada={onCancelada} onError={onError} />
    </div>
  );
}

/** «Ya tienes una solicitud»: en lugar de dejar crear otra. */
export function SolicitudExistente({
  slug,
  solicitud,
  onAtras,
  onCambiar,
  onCancelada,
  onError,
}: {
  slug: string;
  solicitud: SolicitudSocio;
  onAtras: () => void;
  onCambiar: () => void;
  onCancelada: () => Promise<void>;
  onError: (e: unknown) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className={TITULO}>Ya tienes una solicitud</h1>
      <p className={SUAVE}>Solo puedes tener una solicitud a la vez.</p>
      <Resumen s={solicitud} chip={PENDIENTE} fecha={antesDel(solicitud)} />
      <Aviso tipo="info" titulo="Para pedir otro paquete, cambia o cancela esta solicitud">
        Si la cambias, el nuevo la reemplaza y conservas la fecha límite de pago.
      </Aviso>
      <button type="button" className={BOTON} onClick={onCambiar}>
        Cambiar paquete
      </button>
      <CancelarSolicitud slug={slug} solicitud={solicitud} onCancelada={onCancelada} onError={onError} />
    </div>
  );
}

const clasesDe = (n: number | null) => (n === null ? "Clases ilimitadas" : `${n} ${n === 1 ? "clase" : "clases"}`);
const formaDePago = (p: PaqueteTienda) =>
  p.tarjeta && p.efectivo ? "Tarjeta o recepción" : p.tarjeta ? "Pago con tarjeta" : "Pago en recepción";

/** El renglón bajo el nombre. Las clases se omiten si el nombre ya las dice y hay precio por clase. */
function detalleDe(p: PaqueteTienda, conVigencia: boolean) {
  const clases = p.precioPorClase && p.nombre.includes(String(p.clases)) ? null : clasesDe(p.clases);
  return [
    clases,
    p.esPrueba ? "una por persona" : null,
    p.precioPorClase ? `${dinero(p.precioPorClase)} por clase` : null,
    formaDePago(p),
    conVigencia ? `${p.vigenciaDias} ${p.vigenciaDias === 1 ? "día" : "días"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Elegir un paquete y seguir con «Continuar». Con socio sigue a «Tu compra»; el visitante (`socio` null) pasa antes por
 * entrar. Con `reemplaza` es «Cambiar paquete», que pide directo en recepción.
 */
export function ElegirPaquete({
  slug,
  socio,
  paquetes,
  inicial,
  reemplaza,
  avisoTarjeta,
  sinAcceso,
  onAtras,
  onPedida,
  onElegir,
  onError,
}: {
  slug: string;
  socio: Socio | null;
  paquetes: PaqueteTienda[];
  inicial: string | null;
  reemplaza?: SolicitudSocio;
  /** «Pago con tarjeta no disponible por ahora»: el gimnasio tiene paquetes de tarjeta pero no Stripe conectado. */
  avisoTarjeta?: boolean;
  /** El gimnasio no deja entrar en línea: el visitante solo consulta. */
  sinAcceso?: boolean;
  onAtras: () => void;
  onPedida?: () => Promise<void>;
  onElegir?: (p: PaqueteTienda) => void;
  onError?: (e: unknown) => void;
}) {
  // «Cambiar paquete» solo reemplaza una solicitud de recepción: ahí solo valen los de efectivo.
  const disponibles = reemplaza ? paquetes.filter((p) => p.efectivo) : paquetes;
  const colaLlena = !!socio && socio.puedeReservar && socio.enCola !== null;
  // Una llave por intento y paquete: un doble toque no crea dos solicitudes.
  const [intento, setIntento] = useState<{ paqueteId: string | null; llave: string }>(() => ({
    paqueteId: inicial ?? (reemplaza ? null : (disponibles.find((p) => p.masElegido)?.id ?? null)),
    llave: crypto.randomUUID(),
  }));
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const elegido = colaLlena ? undefined : disponibles.find((p) => p.id === intento.paqueteId && p.id !== reemplaza?.paqueteId);
  const vigencia = vigenciaComun(disponibles);
  const conActivo = !!socio && socio.puedeReservar && !!socio.paquete;

  async function pedir(p: PaqueteTienda) {
    setEnviando(true);
    setError(null);
    try {
      await api.pedirPaquete(slug, { paqueteId: p.id, precio: p.precio, llave: intento.llave, reemplaza: reemplaza?.id });
      await onPedida?.();
    } catch (e) {
      setError(mensajeDe(e));
      onError?.(e);
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className={TITULO}>{reemplaza ? "Cambiar paquete" : socio ? "Comprar paquete" : "Elige tu paquete"}</h1>
      {reemplaza && (
        <p className={SUAVE}>
          Al cambiar tu solicitud sigues pagando en recepción, en efectivo. Conservas la fecha límite:{" "}
          {fechaConAnio(reemplaza.pagarAntesDel)}.
        </p>
      )}
      {avisoTarjeta && <Aviso tipo="alerta">Pago con tarjeta no disponible por ahora.</Aviso>}
      {colaLlena ? (
        <Aviso tipo="alerta">Ya tienes un paquete en cola. Cuando termine el activo podrás pedir otro.</Aviso>
      ) : conActivo ? (
        <Aviso tipo="info" titulo="Ya tienes un paquete activo">
          Si compras otro, queda en cola y empieza cuando se agote o venza el actual (vence el {fechaConAnio(socio.paquete!.venceEl)}).
        </Aviso>
      ) : (
        disponibles.length > 0 && (
          <Aviso tipo="info" titulo={vigencia ? `Todos duran ${vigencia} días` : "Cada paquete tiene su vigencia"}>
            La vigencia cuenta desde que se activa el paquete. No hay cobros recurrentes.
          </Aviso>
        )
      )}
      {!reemplaza && socio?.pruebaYaUsada && <p className={SUAVE}>Ya usaste tu clase de prueba.</p>}
      {disponibles.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>Pregunta en recepción por los paquetes.</p>}
      <div role="radiogroup" aria-label="Paquetes" className="flex flex-col gap-3">
        {disponibles.map((p) => {
          const actual = p.id === reemplaza?.paqueteId;
          return (
            <Opcion
              key={p.id}
              marcada={p.id === elegido?.id}
              disabled={actual || colaLlena}
              onClick={() => setIntento({ paqueteId: p.id, llave: crypto.randomUUID() })}
              titulo={`${p.nombre} · ${dinero(p.precio)}`}
              etiqueta={
                <>
                  {p.esPrueba && <Pildora tono="marca">Solo tarjeta</Pildora>}
                  {p.masElegido && <Pildora tono="violeta">Más elegido</Pildora>}
                </>
              }
              detalle={actual ? "Es el que pediste" : detalleDe(p, !vigencia)}
            />
          );
        })}
      </div>
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      )}
      {sinAcceso ? (
        <p className={SUAVE}>Para comprar, pregunta en recepción.</p>
      ) : (
        <button
          type="button"
          className={BOTON}
          disabled={!elegido || enviando}
          onClick={() => elegido && (reemplaza ? void pedir(elegido) : onElegir?.(elegido))}
        >
          Continuar
        </button>
      )}
    </div>
  );
}

/** Lo que sigue después de pedir. */
export function PagarEnRecepcion({
  negocio,
  solicitud,
  puedeReservar,
  onAtras,
  onListo,
}: {
  negocio: string;
  solicitud: SolicitudSocio;
  puedeReservar: boolean;
  onAtras: () => void;
  onListo: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} a="Paquetes" />
      <h1 className={TITULO}>Págalo en recepción</h1>
      <p className={SUAVE}>Elegiste pagar en recepción.</p>
      <Filas
        filas={[
          ["Paquete", solicitud.paquete],
          ["Clases", solicitud.clases === null ? "Ilimitadas" : String(solicitud.clases)],
          ["Vigencia", `${solicitud.vigenciaDias} días desde que se activa`],
          ["A más tardar el", fechaConAnio(solicitud.pagarAntesDel)],
          ["Total", `${dinero(solicitud.precio)} MXN`],
        ]}
      />
      <Aviso tipo="info" titulo={`Ve a recepción de ${negocio}`}>
        Paga {dinero(solicitud.precio)} a más tardar el {fechaConAnio(solicitud.pagarAntesDel)}. Recepción confirma tu pago y tu paquete se
        activa en ese momento.{!puedeReservar && " Hasta entonces no puedes reservar clases."}
      </Aviso>
      <button type="button" className={BOTON} onClick={onListo}>
        Entendido
      </button>
    </div>
  );
}
