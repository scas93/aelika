import type { HorarioSemana } from "./api";
import { ANTICIPACIONES, DIAS } from "./reglas-venta";
import { formatMoney } from "./format";

export const fechaLarga = (iso: string) =>
  new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Mexico_City" }).format(new Date(iso));

export const precioAlMes = (precio: string) => `${formatMoney(precio)} al mes`;

export const sinProtocolo = (url: string) => url.replace(/^https?:\/\//, "");

/** «Lunes a sábado, 09:00 a 18:00» y aparte «Domingo cerrado»: junta días seguidos con el mismo horario. */
export function resumenHorario(horario: HorarioSemana | null): string[] {
  if (!horario) return [];
  const grupos: { desde: string; hasta: string; texto: string; cerrado: boolean }[] = [];
  for (const { key, nombre } of DIAS) {
    const dia = horario[key];
    const cerrado = !dia?.abierto;
    const texto = cerrado ? "cerrado" : `${dia.apertura} a ${dia.cierre}`;
    const ultimo = grupos.at(-1);
    if (ultimo?.texto === texto) ultimo.hasta = nombre;
    else grupos.push({ desde: nombre, hasta: nombre, texto, cerrado });
  }
  return grupos
    .sort((a, b) => Number(a.cerrado) - Number(b.cerrado))
    .map((g) => {
      const dias = g.desde === g.hasta ? g.desde : `${g.desde} a ${g.hasta.toLowerCase()}`;
      return g.cerrado ? `${dias} cerrado` : `${dias}, ${g.texto}`;
    });
}

export function resumenPedidos(anticipacionMinutos: number, diasMax: number): string {
  const conocida = ANTICIPACIONES.find((a) => a.minutos === anticipacionMinutos)?.nombre;
  const anticipacion = anticipacionMinutos === 0 ? "sin anticipación" : `con ${conocida ?? `${anticipacionMinutos} minutos`} de anticipación`;
  return `Pedidos ${anticipacion} y hasta ${diasMax} días adelante`;
}
