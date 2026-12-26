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
import { Atras, Aviso, BOTON, BOTON_SECUNDARIO, Pildora, SUAVE, TARJETA, TITULO, type TonoPildora } from "./ui";
import { comoSePaga } from "./comunes";

const mensajeDe = (e: unknown) => (e instanceof TiendaGimnasioError ? e.message : "Algo salió mal. Intenta de nuevo.");
const detalleDe = (p: { clases: number | null; vigenciaDias: number }) =>
  `${p.clases === null ? "Clases ilimitadas" : `${p.clases} ${p.clases === 1 ? "clase" : "clases"}`} · ${p.vigenciaDias} ${p.vigenciaDias === 1 ? "día" : "días"}`;

function Resumen({ s, chip, fecha }: { s: SolicitudSocio; chip: [string, TonoPildora]; fecha: string }) {
  return (
    <>
      <span className="self-start">
        <Pildora tono={chip[1]}>{chip[0]}</Pildora>
      </span>
      <span className="font-semibold">{s.paquete}</span>
      <span className="text-2xl font-extrabold">{dinero(s.precio)}</span>
      <span className={SUAVE}>{fecha}</span>
    </>
  );
}

const PENDIENTE: [string, TonoPildora] = ["Pendiente de pago", "neutro"];
const antesDel = (s: SolicitudSocio) => `Págalo a más tardar el ${fechaConAnio(s.pagarAntesDel)}`;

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
        <div role="dialog" aria-modal="true" aria-label="Cancelar solicitud" className="fixed inset-0 z-10 flex items-end justify-center bg-black/50 p-4">
          <div className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-white p-5">
            <h2 className="text-lg font-bold">¿Cancelar tu solicitud?</h2>
            <p className="text-sm">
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
      <div className={`${TARJETA} flex flex-col gap-2`}>
        <Resumen s={s} chip={["Caducada", "rosa"]} fecha={`Caducó el ${fechaConAnio(s.pagarAntesDel)}`} />
        <p className="font-semibold">Tu solicitud caducó</p>
        <p className={SUAVE}>No se hizo ningún cobro. Si todavía quieres este paquete, pídelo de nuevo.</p>
        <button type="button" className={BOTON} onClick={() => onPedirDeNuevo(s.paqueteId)}>
          Pedir de nuevo
        </button>
      </div>
    );
  return (
    <div className={`${TARJETA} flex flex-col gap-2`}>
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
      <div className={`${TARJETA} flex flex-col gap-1`}>
        <Resumen s={solicitud} chip={PENDIENTE} fecha={antesDel(solicitud)} />
      </div>
      <p className={SUAVE}>
        Para pedir otro paquete, cambia o cancela esta solicitud. Si la cambias, el nuevo la reemplaza y conservas la fecha límite de
        pago.
      </p>
      <button type="button" className={BOTON} onClick={onCambiar}>
        Cambiar paquete
      </button>
      <CancelarSolicitud slug={slug} solicitud={solicitud} onCancelada={onCancelada} onError={onError} />
    </div>
  );
}

/** Elegir un paquete para pagarlo en recepción. Con `reemplaza`, es «Cambiar paquete». */
export function ElegirPaquete({
  slug,
  socio,
  paquetes,
  inicial,
  reemplaza,
  avisoTarjeta,
  onAtras,
  onPedida,
  onElegir,
  onError,
}: {
  slug: string;
  socio: Socio;
  paquetes: PaqueteTienda[];
  inicial: string | null;
  reemplaza?: SolicitudSocio;
  /** «Pago con tarjeta no disponible por ahora»: el gimnasio tiene paquetes de tarjeta pero no Stripe conectado. */
  avisoTarjeta?: boolean;
  onAtras: () => void;
  onPedida: () => Promise<void>;
  /** Sin `reemplaza`: sigue a «Tu compra» (tarjeta o recepción). */
  onElegir?: (p: PaqueteTienda) => void;
  onError: (e: unknown) => void;
}) {
  // Una llave por intento y paquete: un doble toque no crea dos solicitudes.
  const [intento, setIntento] = useState<{ paqueteId: string | null; llave: string }>(() => ({
    paqueteId: inicial,
    llave: crypto.randomUUID(),
  }));
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // «Cambiar paquete» solo reemplaza una solicitud de recepción: ahí solo valen los de efectivo.
  const disponibles = reemplaza ? paquetes.filter((p) => p.efectivo) : paquetes;
  const elegido = disponibles.find((p) => p.id === intento.paqueteId && p.id !== reemplaza?.paqueteId);
  const colaLlena = socio.puedeReservar && socio.enCola !== null;

  async function pedir(p: PaqueteTienda) {
    setEnviando(true);
    setError(null);
    try {
      await api.pedirPaquete(slug, { paqueteId: p.id, precio: p.precio, llave: intento.llave, reemplaza: reemplaza?.id });
      await onPedida();
    } catch (e) {
      setError(mensajeDe(e));
      onError(e);
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className={TITULO}>{reemplaza ? "Cambiar paquete" : "Comprar paquete"}</h1>
      <p className={SUAVE}>
        {reemplaza
          ? "Al cambiar tu solicitud sigues pagando en recepción, en efectivo."
          : `Elige tu paquete. ${comoSePaga(paquetes) ?? ""}`.trim()}
      </p>
      {avisoTarjeta && <Aviso tipo="alerta">Pago con tarjeta no disponible por ahora.</Aviso>}
      {!reemplaza && socio.pruebaYaUsada && <p className={SUAVE}>Ya usaste tu clase de prueba.</p>}
      {reemplaza && <p className={SUAVE}>Conservas la fecha límite: {fechaConAnio(reemplaza.pagarAntesDel)}.</p>}
      {colaLlena ? (
        <Aviso tipo="alerta">Ya tienes un paquete en cola. Cuando termine el activo podrás pedir otro.</Aviso>
      ) : (
        socio.puedeReservar &&
        socio.paquete && (
          <Aviso tipo="info" titulo="Ya tienes un paquete activo">
            Si compras otro, queda en cola y empieza cuando se agote o venza el actual (vence el {fechaConAnio(socio.paquete.venceEl)}).
          </Aviso>
        )
      )}
      {disponibles.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>Pregunta en recepción por los paquetes.</p>}
      <div role="radiogroup" aria-label="Paquetes" className="flex flex-col gap-3">
        {disponibles.map((p) => {
          const actual = p.id === reemplaza?.paqueteId;
          const marcado = p.id === elegido?.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={marcado}
              disabled={actual || colaLlena}
              onClick={() => setIntento({ paqueteId: p.id, llave: crypto.randomUUID() })}
              className={`${TARJETA} flex items-center gap-3 text-left disabled:opacity-50`}
            >
              <span aria-hidden="true" className="gym-radio" />
              <span className="flex min-w-0 flex-1 flex-col items-start">
                {p.esPrueba && (
                  <span className="mb-1">
                    <Pildora tono="marca">Clase de prueba · solo tarjeta</Pildora>
                  </span>
                )}
                {p.masElegido && (
                  <span className="mb-1">
                    <Pildora tono="violeta">Más elegido</Pildora>
                  </span>
                )}
                <span className="font-semibold">{p.nombre}</span>
                <span className={SUAVE}>{actual ? "Es el que pediste" : detalleDe(p)}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="text-lg font-bold">{dinero(p.precio)}</span>
                {p.precioPorClase && <span className={SUAVE}>{dinero(p.precioPorClase)} por clase</span>}
              </span>
            </button>
          );
        })}
      </div>
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      )}
      <button type="button" className={BOTON} disabled={!elegido || enviando || colaLlena} onClick={() => (elegido ? (reemplaza || !onElegir || !elegido.tarjeta ? void pedir(elegido) : onElegir(elegido)) : undefined)}>
        Continuar
      </button>
    </div>
  );
}

/** Lo que sigue después de pedir. */
export function PagarEnRecepcion({ negocio, solicitud, onListo }: { negocio: string; solicitud: SolicitudSocio; onListo: () => void }) {
  const filas: [string, string][] = [
    ["Paquete", solicitud.paquete],
    ["Clases", solicitud.clases === null ? "Ilimitadas" : String(solicitud.clases)],
    ["Vigencia", `${solicitud.vigenciaDias} días desde que se activa`],
    ["A más tardar el", fechaConAnio(solicitud.pagarAntesDel)],
    ["Total", `${dinero(solicitud.precio)} MXN`],
  ];
  return (
    <div className="flex flex-col gap-3">
      <h1 className={TITULO}>Págalo en recepción</h1>
      <p className={SUAVE}>Elegiste pagar en recepción.</p>
      <dl className={`${TARJETA} flex flex-col gap-2`}>
        {filas.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className={SUAVE}>{k}</dt>
            <dd className="text-right text-sm font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <Aviso tipo="info" titulo={`Ve a recepción de ${negocio}`}>
        Paga {dinero(solicitud.precio)} a más tardar el {fechaConAnio(solicitud.pagarAntesDel)}. Recepción confirma tu pago y tu paquete se
        activa en ese momento.
      </Aviso>
      <button type="button" className={BOTON} onClick={onListo}>
        Entendido
      </button>
    </div>
  );
}
