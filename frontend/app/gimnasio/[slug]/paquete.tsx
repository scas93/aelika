"use client";

import { diaCorto, fechaConAnio, fechaLarga, numeroDeDia, type ReservacionSocio, type Socio } from "@/lib/gimnasio-tienda-api";
import type { TextosDeCompra } from "./comunes";
import { BOTON, Icono, Pildora, SUAVE, type TonoPildora } from "./ui";

/** Con más tramos que esto, la barra es continua: los segmentos dejarían de distinguirse. */
const MAX_TRAMOS = 20;

/** Toda la tarjeta se toca: un botón encima de todo; lo que tenga su propio botón va por encima de él. */
function Tocable({ etiqueta, onClick }: { etiqueta: string; onClick: () => void }) {
  return <button type="button" aria-label={etiqueta} onClick={onClick} className="absolute inset-0 cursor-pointer rounded-[inherit] active:bg-black/5" />;
}

function Barra({ restantes, total }: { restantes: number; total: number }) {
  if (total > MAX_TRAMOS)
    return (
      <span aria-hidden="true" data-barra="continua" className="block h-2 overflow-hidden rounded-full bg-(--linea)">
        <span className="block h-full bg-(--tinta)" style={{ width: `${Math.min(100, (100 * restantes) / total)}%` }} />
      </span>
    );
  return (
    <span aria-hidden="true" data-barra="tramos" className="flex gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} data-libre={i < restantes || undefined} className={`h-2 flex-1 rounded-full ${i < restantes ? "bg-(--tinta)" : "bg-(--linea)"}`} />
      ))}
    </span>
  );
}

const PILDORA_DE_ESTADO: Partial<Record<Socio["estadoPaquete"], [string, TonoPildora]>> = {
  ACTIVO: ["Activo", "exito"],
  POR_VENCER: ["Por vencer", "violeta"],
  PRUEBA: ["Prueba", "marca"],
};
const PENDIENTE: [string, TonoPildora] = ["Pendiente de pago", "neutro"];

/**
 * La tarjeta del paquete del socio, en el inicio y (más grande) en «Mi paquete». No cambia el estado que calcula el servidor; la
 * única lectura propia es «Sin clases» con saldo 0 aunque le queden reservaciones por venir.
 */
export function TarjetaPaquete({
  socio,
  textos,
  ir,
  grande = false,
}: {
  socio: Socio;
  textos: TextosDeCompra;
  ir: (vista: string) => void;
  grande?: boolean;
}) {
  const p = socio.paquete;
  const pendiente = socio.solicitud?.estado === "PENDIENTE" ? socio.solicitud : null;
  const agotado = !!p && !p.ilimitado && p.clasesRestantes === 0;
  const cola = socio.enCola;

  let pildora: [string, TonoPildora] | null;
  let mensaje: string | null = null;
  let accion: [string, string] | null = null;
  if (p) {
    pildora = agotado ? ["Sin clases", "ambar"] : (PILDORA_DE_ESTADO[socio.estadoPaquete] ?? null);
    if (agotado) {
      mensaje = `Ya usaste tus clases. Vence el ${fechaConAnio(p.venceEl)}.`;
      // Con uno en cola no se puede comprar otro.
      if (pendiente) {
        pildora = PENDIENTE;
        accion = ["Ver solicitud", "paquetes"];
      } else if (!cola) accion = ["Comprar otro paquete", "paquetes"];
    }
  } else if (pendiente) {
    pildora = PENDIENTE;
    mensaje = `Págalo en recepción a más tardar el ${fechaConAnio(pendiente.pagarAntesDel)}. Tu paquete se activa cuando recepción confirme tu pago.`;
    accion = ["Ver solicitud", "paquetes"];
  } else if (socio.tuvoPaquete) {
    pildora = ["Caducado", "rosa"];
    mensaje = `Tu paquete venció. ${textos.sinPaquete}`;
    accion = ["Comprar paquete", "paquetes"];
  } else {
    pildora = null;
    mensaje = textos.sinPaquete;
    accion = ["Ver paquetes", "paquetes"];
  }

  const nombre = p?.nombre ?? pendiente?.paquete;
  return (
    <section
      aria-label="Tu paquete"
      className={`relative flex flex-col rounded-2xl border border-(--linea) bg-(--superficie) ${grande ? "gap-4 p-5" : "gap-3 p-4"}`}
    >
      {!grande && <Tocable etiqueta="Ver mi paquete" onClick={() => ir("paquete")} />}
      {(nombre || pildora) && (
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-xs font-bold tracking-[0.14em] wrap-anywhere text-(--apagado) uppercase">{nombre}</span>
          {pildora && <Pildora tono={pildora[1]}>{pildora[0]}</Pildora>}
        </div>
      )}
      {p ? (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className={`leading-none font-extrabold ${p.ilimitado ? "text-4xl" : grande ? "text-7xl" : "text-5xl"}`}>
              {p.ilimitado ? "Ilimitado" : p.clasesRestantes}
            </span>
            <span className={SUAVE}>
              {p.ilimitado
                ? "clases sin límite"
                : p.clasesTotales === null
                  ? "clases disponibles"
                  : `de ${p.clasesTotales} ${p.clasesTotales === 1 ? "clase disponible" : "clases disponibles"}`}
            </span>
          </p>
          {!p.ilimitado && !!p.clasesTotales && <Barra restantes={p.clasesRestantes ?? 0} total={p.clasesTotales} />}
          {!agotado && <p className="text-sm font-semibold">Vence el {fechaConAnio(p.venceEl)}</p>}
          {p.vigenciaExtendida && <p className="text-sm text-(--exito)">Se amplió porque el gimnasio canceló una clase.</p>}
        </>
      ) : (
        !pendiente && <p className="text-lg font-bold">{socio.tuvoPaquete ? "Ya no tienes un paquete vigente" : "Aún no tienes un paquete"}</p>
      )}
      {mensaje && <p className={SUAVE}>{mensaje}</p>}
      {p && pendiente && !agotado && (
        <p className={SUAVE}>
          Pendiente de pago: {pendiente.paquete}. Págalo en recepción a más tardar el {fechaConAnio(pendiente.pagarAntesDel)}.
        </p>
      )}
      {cola && (
        <p className="border-t border-(--linea) pt-3 text-sm">
          <span className="font-bold">Siguiente: {cola.nombre}</span> ·{" "}
          {cola.empiezaComoMaximoEl
            ? `se activa a más tardar el ${fechaConAnio(cola.empiezaComoMaximoEl)}`
            : "se activa cuando termine el actual"}
          {grande && (
            <span className="block text-(--apagado)">
              {cola.clases === null ? "Clases ilimitadas" : `${cola.clases} ${cola.clases === 1 ? "clase" : "clases"}`} · {cola.vigenciaDias} días.
              Si agotas las clases antes, empieza antes.
            </span>
          )}
        </p>
      )}
      {/* Con paquete y saldo, la solicitud pendiente también necesita su acceso. */}
      {(accion ?? (p && pendiente ? ["Ver solicitud", "paquetes"] : null)) && (
        <button type="button" className={`${BOTON} relative`} onClick={() => ir(accion?.[1] ?? "paquetes")}>
          {accion?.[0] ?? "Ver solicitud"}
        </button>
      )}
    </section>
  );
}

/** «Tu próxima clase», o la invitación a reservar cuando no hay ninguna y puede hacerlo. */
export function ProximaClase({
  reservacion: r,
  puedeReservar,
  ir,
}: {
  reservacion?: ReservacionSocio;
  puedeReservar: boolean;
  ir: (vista: string) => void;
}) {
  if (!r && !puedeReservar) return null;
  return (
    <div className="relative flex items-center gap-3 rounded-2xl border border-(--linea) bg-(--superficie) p-3">
      <Tocable
        etiqueta={r ? `Tu próxima clase: ${r.disciplina}, ${fechaLarga(r.fecha)} a las ${r.hora}` : "Reservar una clase"}
        onClick={() => ir(r ? "reservaciones" : "reservar")}
      />
      {r ? (
        <>
          <span className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-(--tinta) text-white">
            <span className="text-[11px] font-bold tracking-wider uppercase">{diaCorto(r.fecha).replace(".", "")}</span>
            <span className="text-xl leading-none font-extrabold">{numeroDeDia(r.fecha)}</span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-xs text-(--apagado)">Tu próxima clase</span>
            <span className="font-bold wrap-anywhere">{r.disciplina}</span>
            <span className="text-sm text-(--apagado)">
              {r.hora.replace(/^0/, "")} · Instructor {r.instructor}
            </span>
          </span>
        </>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-bold">No tienes clases por venir</span>
          <span className="text-sm text-(--apagado)">Reserva tu siguiente clase.</span>
        </span>
      )}
      <span className="size-5 shrink-0 text-(--apagado)">
        <Icono nombre="flecha" />
      </span>
    </div>
  );
}
