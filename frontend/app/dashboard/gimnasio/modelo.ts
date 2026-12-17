import type { BadgeVariant } from "../_components/Badge";
import type { ClaseGimnasio, EstadoClase, PaqueteGimnasio, Role } from "@/lib/api";

/** En el gimnasio el rol interno DUENO se muestra como «Dueño» (en el resto del panel es «Admin»). */
export const ROL_GIMNASIO: Record<Role, string> = { DUENO: "Dueño", GERENTE: "Gerente", OPERADOR: "Operador" };

// Las fechas "YYYY-MM-DD" son de calendario: se formatean en UTC para que el navegador no las mueva de día.
const fechaUTC = (fecha: string) => new Date(`${fecha}T12:00:00Z`);
const formato = (opciones: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", ...opciones });
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** «Martes 15 de diciembre de 2026». */
export const fechaLarga = (fecha: string) =>
  mayuscula(formato({ weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(fechaUTC(fecha)).replace(",", ""));

export const diaCorto = (fecha: string) => mayuscula(formato({ weekday: "short" }).format(fechaUTC(fecha)).replace(".", ""));

export function sumarDias(fecha: string, dias: number) {
  const d = fechaUTC(fecha);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** 1 = lunes … 7 = domingo. */
export const diaIso = (fecha: string) => fechaUTC(fecha).getUTCDay() || 7;

export const DIAS = [
  { n: 1, corto: "Lun", largo: "lunes" },
  { n: 2, corto: "Mar", largo: "martes" },
  { n: 3, corto: "Mié", largo: "miércoles" },
  { n: 4, corto: "Jue", largo: "jueves" },
  { n: 5, corto: "Vie", largo: "viernes" },
  { n: 6, corto: "Sáb", largo: "sábado" },
  { n: 7, corto: "Dom", largo: "domingo" },
];

export function listaDias(dias: number[]) {
  const nombres = [...dias].sort((a, b) => a - b).map((n) => DIAS[n - 1].largo);
  return nombres.length < 2 ? (nombres[0] ?? "") : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
}

/** Hasta la última clase real de la serie (no el fin de la ventana). Sin ninguna por venir, no inventa una fecha. */
export const textoSerie = (serie: NonNullable<ClaseGimnasio["serie"]>) =>
  serie.hasta
    ? `Se repite ${listaDias(serie.dias)} hasta el ${fechaLarga(serie.hasta).replace(/^\S+ /, "")}`
    : `Se repite ${listaDias(serie.dias)}. No quedan clases por venir en esta serie.`;

/** «5 de enero». */
export const diaYMes = (fecha: string) => formato({ day: "numeric", month: "long" }).format(fechaUTC(fecha));

export const ESTADO_CLASE: Record<EstadoClase, { texto: string; variante: BadgeVariant }> = {
  PROXIMA: { texto: "Próxima", variante: "neutro" },
  EN_CURSO: { texto: "En curso", variante: "info" },
  LLENA: { texto: "Llena", variante: "advertencia" },
  TERMINADA: { texto: "Terminada", variante: "exito" },
  CANCELADA: { texto: "Cancelada", variante: "peligro" },
};

export const dinero = (precio: string) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(precio));

export const metodosDePago = (p: Pick<PaqueteGimnasio, "aceptaTarjeta" | "aceptaEfectivo">) =>
  p.aceptaTarjeta && p.aceptaEfectivo ? "Tarjeta y efectivo" : p.aceptaTarjeta ? "Solo tarjeta" : "Solo efectivo";

export const limiteTexto = (n: number | null) => (n === null ? "Sin límite" : `${n} por persona`);
