// Tienda pública del gimnasio. Las llamadas van al MISMO dominio (rewrite /api-portal → API, ver next.config.ts): la cookie de
// sesión del socio es de primera parte y HttpOnly; aquí nunca se lee ni se guarda un token.
import type { HorarioSemana } from "./api";
import type { ColorMarca } from "./marca";

export class TiendaGimnasioError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    /** Solo en un 429 del acceso. */
    public reintentarEnSegundos?: number,
    /** Solo en el acceso: qué salió mal. La pantalla decide con esto, no con el mensaje. */
    public tipoError?: string,
  ) {
    super(message);
    this.name = "TiendaGimnasioError";
  }
}

export interface InfoGimnasio {
  nombre: string;
  logoUrl: string | null;
  colorMarca: ColorMarca | null;
  ubicacion: string | null;
  /** Teléfono de recepción (10 dígitos) y horario; null o ausentes si el gimnasio no los capturó. */
  telefono?: string | null;
  logoFondo?: "CLARO" | "OSCURO" | null;
  horario?: HorarioSemana | null;
  horasCancelacion: number;
  accesoDisponible: boolean;
  /** Stripe conectado y cobros habilitados. Sin él, la tienda solo ofrece efectivo y lo dice. */
  tarjetaDisponible: boolean;
  /** Hay paquetes (la prueba o los de solo tarjeta) que no se muestran porque no hay Stripe. */
  hayPaquetesSoloTarjeta: boolean;
}

export interface ClaseTienda {
  id: string;
  disciplina: string;
  instructor: string;
  fecha: string;
  hora: string;
  horaFin: string;
  duracionMinutos: number;
  disponibles: number;
  estado: "PROXIMA" | "LLENA" | "EN_CURSO" | "TERMINADA" | "CANCELADA";
  /** Solo con sesión: su reservación en esta clase. */
  reservacionId?: string | null;
}

export interface HorarioTienda {
  hoy: string;
  hasta: string;
  clases: ClaseTienda[];
}

export interface PaqueteTienda {
  id: string;
  nombre: string;
  clases: number | null;
  precio: string;
  precioPorClase: string | null;
  masElegido: boolean;
  vigenciaDias: number;
  esPrueba: boolean;
  /** Se puede pagar en recepción (nunca la prueba). */
  efectivo: boolean;
  /** Se puede pagar con tarjeta (y el gimnasio tiene Stripe conectado). */
  tarjeta: boolean;
}

export interface VistaCompra {
  paquete: { id: string; nombre: string; clases: number | null; precio: string; vigenciaDias: number; esPrueba: boolean };
  metodos: { tarjeta: boolean; efectivo: boolean };
  tarjetaNoDisponible: boolean;
  /** Queda en cola y empieza como máximo el día `empiezaEl`; si no, se activa hoy. */
  enCola: boolean;
  empiezaEl: string | null;
}

export interface InicioDePago {
  id: string;
  estado: "PENDIENTE" | "PAGADO" | "REEMBOLSO_PENDIENTE" | "REEMBOLSADO" | "CANCELADO";
  clientSecret: string | null;
  paquete: string;
  total: string;
  esPrueba: boolean;
}

export interface ResultadoDePago {
  id: string;
  estado: "PENDIENTE" | "PAGADO" | "REEMBOLSANDO" | "REEMBOLSADO" | "CANCELADO";
  paquete: string;
  total: string;
  esPrueba: boolean;
  /** Si se reembolsó: por qué. */
  mensaje: string | null;
  compra: { enCola: boolean; empiezaEl: string | null; venceEl: string | null; clases: number | null } | null;
}

export interface ReservacionSocio {
  id: string;
  claseId: string;
  disciplina: string;
  instructor: string;
  fecha: string;
  hora: string;
  estado: "ACTIVA" | "CANCELADA_DEVUELTA" | "CANCELADA_PERDIDA" | "CLASE_CANCELADA" | "COMPRA_ANULADA";
  cambioDeHorario: boolean;
  canceladaPorElGimnasio: boolean;
  puedeCancelar: boolean;
  marcada: boolean;
  devolveria: boolean;
  inicio: string;
  porVenir: boolean;
}

export interface SolicitudSocio {
  id: string;
  paqueteId: string;
  paquete: string;
  precio: string;
  clases: number | null;
  vigenciaDias: number;
  pidioEl: string;
  /** Último día para pagarlo. */
  pagarAntesDel: string;
}

export interface Socio {
  /** Lo que pidió para pagar en recepción: vigente, o la última que caducó. */
  solicitud?: (SolicitudSocio & { estado: "PENDIENTE" | "CADUCADA" }) | null;
  nombre: string;
  hoy: string;
  horasCancelacion: number;
  estadoPaquete: "SIN_PAQUETE" | "VENCIDO" | "SIN_CLASES" | "POR_VENCER" | "ACTIVO" | "PRUEBA";
  tarjetaDisponible?: boolean;
  /** Ya compró su clase de prueba (no se puede otra). */
  pruebaYaUsada?: boolean;
  /** Un pago con tarjeta que se le reembolsó solo (últimos 7 días). */
  pagoReembolsado?: { id: string; paquete: string; total: string; mensaje: string } | null;
  /** Último día en que hoy puede reservar; null sin clases disponibles. */
  reservaHasta: string | null;
  paquete: {
    nombre: string;
    ilimitado: boolean;
    clasesRestantes: number | null;
    clasesTotales: number | null;
    venceEl: string;
    vigenciaExtendida: boolean;
  } | null;
  enCola: { nombre: string; clases: number | null; vigenciaDias: number; empiezaComoMaximoEl: string | null } | null;
  tuvoPaquete: boolean;
  puedeReservar: boolean;
  reservaciones: ReservacionSocio[];
}

async function llamar<T>(slug: string, ruta: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api-portal/public/gimnasio/${encodeURIComponent(slug)}${ruta}`, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json", "x-gimnasio-request": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new TiendaGimnasioError("No pudimos conectarnos. Revisa tu internet e intenta de nuevo.", 0);
  }
  const cuerpo = (await res.json().catch(() => null)) as { message?: unknown; code?: string; reintentarEnSegundos?: number; tipoError?: string } | null;
  if (!res.ok) {
    const m = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new TiendaGimnasioError(typeof m === "string" ? m : "Algo salió mal. Intenta de nuevo.", res.status, cuerpo?.code, cuerpo?.reintentarEnSegundos, cuerpo?.tipoError);
  }
  return cuerpo as T;
}

export const api = {
  info: (s: string) => llamar<InfoGimnasio>(s, ""),
  horario: (s: string) => llamar<HorarioTienda>(s, "/horario"),
  paquetes: (s: string) => llamar<PaqueteTienda[]>(s, "/paquetes"),
  pedirCodigo: (s: string, telefono: string) =>
    llamar<{ ok: boolean; reenviarEnSegundos: number }>(s, "/acceso/pedir-codigo", { telefono }),
  verificar: (s: string, telefono: string, codigo: string) =>
    llamar<{ paso: "LISTO" } | { paso: "CONFIRMAR"; nombre: string; pideAviso: boolean } | { paso: "REGISTRAR" }>(s, "/acceso/verificar", {
      telefono,
      codigo,
    }),
  confirmar: (s: string, soyYo: boolean, acepta?: boolean) =>
    llamar<{ entro: boolean }>(s, "/acceso/confirmar", { soyYo, acepta }),
  registrar: (s: string, datos: { nombre: string; correo?: string; acepta: boolean }) =>
    llamar<{ entro: boolean }>(s, "/acceso/registro", datos),
  cerrar: (s: string) => llamar<{ ok: boolean }>(s, "/acceso/cerrar", {}),
  yo: (s: string) => llamar<Socio>(s, "/yo"),
  agenda: (s: string) => llamar<HorarioTienda>(s, "/yo/horario"),
  reservar: (s: string, claseId: string, llave: string) =>
    llamar<{ id: string }>(s, "/yo/reservaciones", { claseId, llave }),
  cancelar: (s: string, id: string) => llamar<{ devuelta: boolean }>(s, `/yo/reservaciones/${id}/cancelar`, {}),
  pedirPaquete: (s: string, datos: { paqueteId: string; precio: string; llave: string; reemplaza?: string }) =>
    llamar<SolicitudSocio>(s, "/yo/solicitudes", datos),
  paquetesSocio: (s: string) => llamar<PaqueteTienda[]>(s, "/yo/paquetes"),
  vistaDeCompra: (s: string, paqueteId: string) => llamar<VistaCompra>(s, `/yo/paquetes/${paqueteId}/compra`),
  iniciarPago: (s: string, datos: { paqueteId: string; precio: string; llave: string }) =>
    llamar<InicioDePago>(s, "/yo/pagos", datos),
  estadoDePago: (s: string, id: string) => llamar<ResultadoDePago>(s, `/yo/pagos/${id}`),
  cancelarSolicitud: (s: string, id: string) => llamar<{ ok: boolean }>(s, `/yo/solicitudes/${id}/cancelar`, {}),
};

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
export const dinero = (monto: string) => pesos.format(Number(monto));

const formato = (opciones: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", ...opciones });
  return (fecha: string) => f.format(new Date(`${fecha}T12:00:00Z`));
};
export const fechaLarga = formato({ weekday: "long", day: "numeric", month: "long" });
export const fechaConAnio = formato({ day: "numeric", month: "long", year: "numeric" });
export const diaCorto = formato({ weekday: "short" });
export const numeroDeDia = formato({ day: "numeric" });

/** Los 8 días de la tienda: hoy y los 7 siguientes. */
export function diasDelHorario(hoy: string, hasta: string) {
  const dias: string[] = [];
  for (let d = new Date(`${hoy}T12:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1))
    dias.push(d.toISOString().slice(0, 10));
  return dias;
}

/** La regla de cancelación, con las horas de Ajustes. */
export const textoCancelacion = (horas: number) =>
  horas === 0
    ? "Puedes cancelar hasta que empiece la clase y se te devuelve."
    : `Si cancelas con ${horas} ${horas === 1 ? "hora" : "horas"} o más, se te devuelve la clase. Con menos tiempo, se pierde.`;

/** «Faltan 5 horas»: cuánto falta para que empiece una clase. */
export function faltaPara(inicio: string, ahora: number) {
  const minutos = Math.max(0, Math.floor((new Date(inicio).getTime() - ahora) / 60_000));
  const [n, unidad] =
    minutos < 60 ? [minutos, "minuto"] : minutos < 48 * 60 ? [Math.floor(minutos / 60), "hora"] : [Math.floor(minutos / 1440), "día"];
  return `${n === 1 ? "Falta" : "Faltan"} ${n} ${unidad}${n === 1 ? "" : "s"}`;
}

/** El teléfono mexicano de 10 dígitos con su prefijo: «+52 55 1234 5678». */
export function telefonoConPrefijo(telefono: string) {
  const d = telefono.replace(/\D/g, "").slice(-10);
  return `+52 ${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}`;
}
