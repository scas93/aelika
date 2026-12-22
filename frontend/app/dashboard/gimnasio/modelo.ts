import type { BadgeVariant } from "../_components/Badge";
import type { ClaseGimnasio, EstadoClase, EstadoCompraPaquete, EstadoReservacion, EstadoSocio, PaqueteGimnasio, Role } from "@/lib/api";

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

/** «5 de enero de 2027». */
export const fechaConAnio = (fecha: string) => formato({ day: "numeric", month: "long", year: "numeric" }).format(fechaUTC(fecha));

/** «55 1234 5678» (el teléfono se guarda con 10 dígitos). */
export const telefonoBonito = (t: string) => (/^\d{10}$/.test(t) ? `${t.slice(0, 2)} ${t.slice(2, 6)} ${t.slice(6)}` : t);

export const ESTADO_SOCIO: Record<EstadoSocio, { texto: string; variante: BadgeVariant }> = {
  ACTIVO: { texto: "Activo", variante: "exito" },
  POR_VENCER: { texto: "Por vencer", variante: "advertencia" },
  SIN_CLASES: { texto: "Sin clases", variante: "advertencia" },
  VENCIDO: { texto: "Vencido", variante: "peligro" },
  SIN_PAQUETE: { texto: "Sin paquete", variante: "neutro" },
  PRUEBA: { texto: "Prueba", variante: "info" },
};

export const ESTADO_COMPRA: Record<EstadoCompraPaquete, { texto: string; variante: BadgeVariant }> = {
  CONFIRMADA: { texto: "Activo", variante: "exito" },
  EN_COLA: { texto: "En cola", variante: "info" },
  VENCIDA: { texto: "Vencido", variante: "neutro" },
  DESHECHA: { texto: "Deshecha", variante: "neutro" },
  ANULADA: { texto: "Anulada", variante: "peligro" },
};

export const clasesTexto = (restantes: number | null, ilimitado = restantes === null) =>
  ilimitado ? "Ilimitadas" : `${restantes} ${restantes === 1 ? "clase" : "clases"}`;

/** «1 clase restante», «5 clases restantes», «Ilimitadas». */
export const restantesTexto = (restantes: number | null, ilimitado = restantes === null) =>
  ilimitado ? "Ilimitadas" : `${restantes} ${restantes === 1 ? "clase restante" : "clases restantes"}`;

export const ESTADO_RESERVACION: Record<EstadoReservacion, { texto: string; variante: BadgeVariant }> = {
  ACTIVA: { texto: "Reservada", variante: "exito" },
  CANCELADA_DEVUELTA: { texto: "Cancelada, clase devuelta", variante: "neutro" },
  CANCELADA_PERDIDA: { texto: "Cancelada, clase perdida", variante: "advertencia" },
  CLASE_CANCELADA: { texto: "Clase cancelada, clase devuelta", variante: "neutro" },
  COMPRA_ANULADA: { texto: "Compra anulada", variante: "peligro" },
};

export const MSG_TELEFONO = "Escribe un teléfono mexicano de 10 dígitos. Puedes usar espacios, guiones, paréntesis y el prefijo +52 o 52.";

/**
 * Los 10 dígitos de un teléfono de gimnasio, o null. Misma regla que la API (backend/src/gimnasio/telefono.ts, que es la que decide):
 * acepta espacios, guiones, paréntesis y el prefijo «+52» o «52» con 10 dígitos; rechaza todo lo demás, incluido «+521». Nunca toma
 * «los últimos 10».
 */
export function telefonoGimnasio(entrada: string): string | null {
  const texto = entrada.trim();
  if (!/^\+?[\d\s\-()]+$/.test(texto)) return null;
  const digitos = texto.replace(/\D/g, "");
  if (texto.startsWith("+")) return digitos.length === 12 && digitos.startsWith("52") ? digitos.slice(2) : null;
  if (digitos.length === 10) return digitos;
  return digitos.length === 12 && digitos.startsWith("52") ? digitos.slice(2) : null;
}

/**
 * Cuánto falta para `inicio`, en palabras: «7 días», «1 día 4 h», «5 h 20 min», «40 min». Con menos de un minuto, «menos de 1 min».
 * Es el tiempo real que falta, no el límite del gimnasio.
 */
export function tiempoRestante(inicio: string, ahora: Date = new Date()) {
  const min = Math.max(0, Math.floor((new Date(inicio).getTime() - ahora.getTime()) / 60_000));
  if (min < 1) return "menos de 1 min";
  const dias = Math.floor(min / 1440);
  const horas = Math.floor((min % 1440) / 60);
  const resto = min % 60;
  if (dias > 0) return `${dias} ${dias === 1 ? "día" : "días"}${horas > 0 ? ` ${horas} h` : ""}`;
  if (horas > 0) return `${horas} h${resto > 0 ? ` ${resto} min` : ""}`;
  return `${resto} min`;
}

export const ESTADO_LISTA: Record<"ABIERTA" | "CERRADA", { texto: string; variante: BadgeVariant }> = {
  ABIERTA: { texto: "Lista abierta", variante: "info" },
  CERRADA: { texto: "Lista cerrada", variante: "exito" },
};
