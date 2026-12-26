"use client";

import { useState } from "react";
import {
  diaCorto,
  diasDelHorario,
  dinero,
  fechaLarga,
  numeroDeDia,
  type ClaseTienda,
  type HorarioTienda,
  type PaqueteTienda,
} from "@/lib/gimnasio-tienda-api";
import { Aviso, Pildora, SUAVE, TARJETA, type TonoPildora } from "./ui";

function lugares(c: ClaseTienda) {
  if (c.estado === "CANCELADA") return "Cancelada por el gimnasio";
  if (c.estado === "EN_CURSO") return "En curso";
  if (c.estado === "TERMINADA") return "Terminada";
  if (c.estado === "LLENA") return "Llena";
  return `${c.disponibles} ${c.disponibles === 1 ? "lugar" : "lugares"}`;
}

function tonoDeLugares(c: ClaseTienda): TonoPildora {
  if (c.estado !== "PROXIMA") return "neutro";
  return c.disponibles <= 3 ? "rosa" : "exito";
}

/** El horario de hoy y los 7 días siguientes. Sin `onElegir` es solo de consulta (visitante). */
export function Horario({ horario, onElegir }: { horario: HorarioTienda; onElegir?: (c: ClaseTienda) => void }) {
  const [elegido, setElegido] = useState<string | null>(null);
  const dias = diasDelHorario(horario.hoy, horario.hasta);
  const dia = elegido ?? horario.hoy;
  const delDia = horario.clases.filter((c) => c.fecha === dia);

  return (
    <div className="flex flex-col gap-3">
      <div className="gym-dias" role="group" aria-label="Día">
        {dias.map((d) => (
          <button key={d} type="button" aria-pressed={d === dia} onClick={() => setElegido(d)}>
            {d === horario.hoy ? "Hoy" : diaCorto(d)} {numeroDeDia(d)}
          </button>
        ))}
      </div>
      <p className="text-sm font-semibold text-(--apagado) first-letter:uppercase">{fechaLarga(dia)}</p>
      {delDia.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>No hay clases este día. Elige otro día.</p>}
      <div className="flex flex-col gap-2">
        {delDia.map((c) => {
          const cancelada = c.estado === "CANCELADA";
          const atenuada = c.estado === "LLENA" || c.estado === "TERMINADA";
          const contenido = (
            <>
              <span className={`w-11 shrink-0 text-[15px] font-bold ${cancelada ? "line-through" : ""}`}>{c.hora}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-bold">{c.disciplina}</span>
                <span className="text-xs text-(--apagado)">Instructor {c.instructor}</span>
              </span>
              {c.reservacionId ? <Pildora tono="marca">Reservada</Pildora> : <Pildora tono={tonoDeLugares(c)}>{lugares(c)}</Pildora>}
            </>
          );
          const clase = `${TARJETA} !px-3 !py-2 flex min-h-16 items-center gap-3 text-left ${atenuada ? "opacity-60" : ""}`;
          const tocable = onElegir && !cancelada && c.estado !== "EN_CURSO" && c.estado !== "TERMINADA";
          return tocable ? (
            <button key={c.id} type="button" onClick={() => onElegir(c)} className={`${clase} cursor-pointer active:opacity-80`}>
              {contenido}
            </button>
          ) : (
            <div key={c.id} className={clase}>
              {contenido}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Lo que se acepta entre estos paquetes. */
function formasDePago(paquetes: PaqueteTienda[]) {
  return { efectivo: paquetes.some((p) => p.efectivo), tarjeta: paquetes.some((p) => p.tarjeta) };
}

/** Cómo se pagan los paquetes que están en pantalla; null si no hay ninguno. */
export function comoSePaga(paquetes: PaqueteTienda[]) {
  const { efectivo, tarjeta } = formasDePago(paquetes);
  if (efectivo && tarjeta) return "Puedes pagar con tarjeta o en recepción, según el paquete.";
  if (tarjeta) return "Los paquetes se pagan con tarjeta, aquí en la tienda.";
  if (efectivo) return "Los paquetes se pagan en recepción, en efectivo.";
  return null;
}

export interface TextosDeCompra {
  sinPaquete: string;
  menu: string;
  otro: string;
}

/** Lo que manda a comprar, según lo que este socio ve en venta (la prueba solo le llega si la puede comprar). */
export function textosDeCompra(paquetes: PaqueteTienda[]): TextosDeCompra {
  const { efectivo, tarjeta } = formasDePago(paquetes);
  const [como, donde] = tarjeta
    ? efectivo
      ? ["Elígelo y págalo aquí o en recepción", "aquí o en recepción"]
      : ["Elígelo y págalo aquí con tarjeta", "aquí con tarjeta"]
    : efectivo
      ? ["Elígelo aquí y págalo en recepción", "en recepción"]
      : [null, null];
  return {
    sinPaquete: `Para reservar necesitas un paquete vigente.${como ? ` ${como}.` : ""}`,
    menu: como ?? "Precios y vigencia",
    otro: `Ya usaste tus clases.${donde ? ` Compra otro paquete ${donde}.` : ""}`,
  };
}

/** La vigencia común de todos, o null si no coinciden. */
export function vigenciaComun(paquetes: PaqueteTienda[]) {
  const dias = paquetes[0]?.vigenciaDias;
  return dias !== undefined && paquetes.every((p) => p.vigenciaDias === dias) ? dias : null;
}

export function ListaPaquetes({ paquetes }: { paquetes: PaqueteTienda[] }) {
  const vigencia = vigenciaComun(paquetes);
  const pago = comoSePaga(paquetes);
  return (
    <div className="flex flex-col gap-3">
      {paquetes.length > 0 && (
        <Aviso tipo="info" titulo={vigencia ? `Todos duran ${vigencia} días` : "Cada paquete tiene su vigencia"}>
          La vigencia cuenta desde que se activa el paquete. No hay cobros recurrentes.
        </Aviso>
      )}
      {pago && <p className={SUAVE}>{pago}</p>}
      {paquetes.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>Pregunta en recepción por los paquetes.</p>}
      {paquetes.map((p) => (
        <div key={p.id} className={`${TARJETA} flex items-center justify-between gap-3`}>
          <div className="flex flex-col items-start">
            {(p.masElegido || p.esPrueba) && (
              <span className="mb-1 flex flex-wrap gap-1">
                {p.masElegido && <Pildora tono="violeta">Más elegido</Pildora>}
                {p.esPrueba && <Pildora tono="marca">Solo tarjeta</Pildora>}
              </span>
            )}
            <span className="font-bold">{p.nombre}</span>
            <span className={SUAVE}>
              {p.clases === null ? "Clases ilimitadas" : `${p.clases} ${p.clases === 1 ? "clase" : "clases"}`} ·{" "}
              {p.vigenciaDias} {p.vigenciaDias === 1 ? "día" : "días"}
              {p.esPrueba && " · una por persona"}
            </span>
          </div>
          <span className="flex shrink-0 flex-col items-end">
            <span className="text-lg font-extrabold">{dinero(p.precio)}</span>
            {p.precioPorClase && <span className={SUAVE}>{dinero(p.precioPorClase)} por clase</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
