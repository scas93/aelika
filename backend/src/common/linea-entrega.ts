import { fechaEnMexico, sumarDiasFecha } from './horario';

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2026-12-07" → "lun 7 dic". Tablas fijas (no Intl): el texto no depende de los datos de ICU del servidor. */
export function fechaCortaEs(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const diaSemana = new Date(Date.UTC(anio, mes - 1, dia, 12)).getUTCDay();
  return `${DIAS_CORTOS[diaSemana]} ${dia} ${MESES_CORTOS[mes - 1]}`;
}

export interface EntregaPedido {
  metodoEntrega: 'RECOGER' | 'DOMICILIO';
  horaRecogidaTipo: 'LO_ANTES_POSIBLE' | 'HORA_ESPECIFICA';
  /** "HH:mm" */
  horaRecogida: string | null;
  /** "YYYY-MM-DD" (America/Mexico_City); null en pedidos anteriores a las reglas de entrega = día de creación. */
  fechaEntrega: string | null;
  createdAt: Date;
}

/**
 * Cuándo es la entrega, para la plantilla de WhatsApp al cliente: "lun 7 dic, 08:30" o "lo antes posible".
 * Sin HOY/MAÑANA: el cliente puede leer el mensaje otro día.
 */
export function cuandoEntrega(entrega: Omit<EntregaPedido, 'metodoEntrega'>): string {
  if (entrega.horaRecogidaTipo !== 'HORA_ESPECIFICA' || !entrega.horaRecogida) {
    return 'lo antes posible';
  }
  const fecha = entrega.fechaEntrega ?? fechaEnMexico(entrega.createdAt);
  return `${fechaCortaEs(fecha)}, ${entrega.horaRecogida}`;
}

/**
 * Línea de entrega de las notificaciones al negocio:
 *   "Recoge: HOY lun 7 dic, 08:30" · "Entrega a domicilio: MAÑANA mar 8 dic, 08:30" · "Recoge: jue 10 dic, 12:00"
 *   y, sin hora específica, "Recoge: lo antes posible".
 * La fecha siempre aparece. HOY/MAÑANA se calculan en America/Mexico_City contra `ahora` (el momento de generar el
 * mensaje, que con tarjeta puede ser posterior a la creación del pedido). Sin fecha guardada se toma el día de creación.
 */
export function construirLineaEntrega(entrega: EntregaPedido, ahora: Date = new Date()): string {
  const etiquetaMetodo = entrega.metodoEntrega === 'DOMICILIO' ? 'Entrega a domicilio' : 'Recoge';
  if (entrega.horaRecogidaTipo !== 'HORA_ESPECIFICA' || !entrega.horaRecogida) {
    return `${etiquetaMetodo}: lo antes posible`;
  }

  const fecha = entrega.fechaEntrega ?? fechaEnMexico(entrega.createdAt);
  const hoy = fechaEnMexico(ahora);
  const prefijo = fecha === hoy ? 'HOY ' : fecha === sumarDiasFecha(hoy, 1) ? 'MAÑANA ' : '';
  return `${etiquetaMetodo}: ${prefijo}${fechaCortaEs(fecha)}, ${entrega.horaRecogida}`;
}
