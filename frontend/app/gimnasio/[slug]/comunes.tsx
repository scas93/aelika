"use client";

import { useState } from "react";
import {
  diaCorto,
  diasDelHorario,
  fechaLarga,
  numeroDeDia,
  type ClaseTienda,
  type HorarioTienda,
  type PaqueteTienda,
} from "@/lib/gimnasio-tienda-api";

export const TARJETA = "rounded-2xl border border-black/10 bg-white p-4";
export const BOTON =
  "w-full rounded-xl bg-marca px-4 py-3 text-base font-semibold text-marca-texto active:opacity-80 disabled:opacity-40";
export const BOTON_SECUNDARIO =
  "w-full rounded-xl border border-black/15 bg-white px-4 py-3 text-base font-semibold active:opacity-80 disabled:opacity-40";
export const ERROR = "rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700";
export const AVISO = "rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900";
export const EXITO = "rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900";
export const SUAVE = "text-sm text-black/60";

export function Atras({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="self-start text-sm font-semibold text-black/60">
      ← Atrás
    </button>
  );
}

export function OpcionMenu({ titulo, detalle, onClick }: { titulo: string; detalle: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${TARJETA} flex flex-col items-start text-left active:opacity-80`}>
      <span className="font-semibold">{titulo}</span>
      <span className={SUAVE}>{detalle}</span>
    </button>
  );
}

function lugares(c: ClaseTienda) {
  if (c.estado === "CANCELADA") return "Cancelada por el gimnasio";
  if (c.estado === "EN_CURSO") return "En curso";
  if (c.estado === "TERMINADA") return "Terminada";
  if (c.estado === "LLENA") return "Llena";
  return `${c.disponibles} ${c.disponibles === 1 ? "lugar" : "lugares"}`;
}

/** El horario de hoy y los 7 días siguientes. Sin `onElegir` es solo de consulta (visitante). */
export function Horario({ horario, onElegir }: { horario: HorarioTienda; onElegir?: (c: ClaseTienda) => void }) {
  const [elegido, setElegido] = useState<string | null>(null);
  const dias = diasDelHorario(horario.hoy, horario.hasta);
  const dia = elegido ?? horario.hoy;
  const delDia = horario.clases.filter((c) => c.fecha === dia);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1 overflow-x-auto pb-1" role="group" aria-label="Día">
        {dias.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={d === dia}
            onClick={() => setElegido(d)}
            className={`flex min-w-11 flex-1 flex-col items-center rounded-xl border px-1 py-2 ${
              d === dia ? "border-transparent bg-marca text-marca-texto" : "border-black/10 bg-white"
            }`}
          >
            <span className="text-xs">{d === horario.hoy ? "Hoy" : diaCorto(d)}</span>
            <span className="text-base font-bold">{numeroDeDia(d)}</span>
          </button>
        ))}
      </div>
      <p className="text-sm font-semibold first-letter:uppercase">{fechaLarga(dia)}</p>
      {delDia.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>No hay clases este día. Elige otro día.</p>}
      {delDia.map((c) => {
        const cancelada = c.estado === "CANCELADA";
        const contenido = (
          <>
            <span className={`w-12 shrink-0 font-bold ${cancelada ? "line-through" : ""}`}>{c.hora}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">{c.disciplina}</span>
              <span className={SUAVE}>Instructor {c.instructor}</span>
            </span>
            <span className={`shrink-0 text-right text-sm ${cancelada ? "font-semibold text-red-700" : "text-black/60"}`}>
              {c.reservacionId ? <span className="font-semibold text-emerald-700">Reservada</span> : lugares(c)}
            </span>
          </>
        );
        const clase = `${TARJETA} flex items-center gap-3 text-left`;
        const tocable = onElegir && !cancelada && c.estado !== "EN_CURSO" && c.estado !== "TERMINADA";
        return tocable ? (
          <button key={c.id} type="button" onClick={() => onElegir(c)} className={`${clase} active:opacity-80`}>
            {contenido}
          </button>
        ) : (
          <div key={c.id} className={`${clase} ${c.estado === "TERMINADA" ? "opacity-50" : ""}`}>
            {contenido}
          </div>
        );
      })}
    </div>
  );
}

const precio = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });

export function ListaPaquetes({ paquetes }: { paquetes: PaqueteTienda[] }) {
  return (
    <div className="flex flex-col gap-3">
      <p className={SUAVE}>Los paquetes se compran en recepción, en efectivo.</p>
      {paquetes.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>Pregunta en recepción por los paquetes.</p>}
      {paquetes.map((p) => (
        <div key={p.id} className={`${TARJETA} flex items-center justify-between gap-3`}>
          <div className="flex flex-col items-start">
            {p.masElegido && (
              <span className="mb-1 rounded-full bg-marca px-2 py-0.5 text-xs font-semibold text-marca-texto">Más elegido</span>
            )}
            <span className="font-semibold">{p.nombre}</span>
            <span className={SUAVE}>
              {p.clases === null ? "Clases ilimitadas" : `${p.clases} ${p.clases === 1 ? "clase" : "clases"}`} ·{" "}
              {p.vigenciaDias} {p.vigenciaDias === 1 ? "día" : "días"}
            </span>
          </div>
          <span className="flex shrink-0 flex-col items-end">
            <span className="text-lg font-bold">{precio.format(Number(p.precio))}</span>
            {p.precioPorClase && <span className={SUAVE}>{precio.format(Number(p.precioPorClase))} por clase</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
