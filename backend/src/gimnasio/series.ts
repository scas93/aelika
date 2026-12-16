import type { Prisma } from '../../generated/prisma/client';
import {
  fechaEnMexico,
  instanteEnMexico,
  sumarDiasFecha,
} from '../common/horario';

export const PERIODOS = [
  'UNA_SEMANA',
  'DOS_SEMANAS',
  'UN_MES',
  'DOS_MESES',
] as const;
export type Periodo = (typeof PERIODOS)[number];

export const aFecha = (d: Date) => d.toISOString().slice(0, 10);
export const aDate = (fecha: string) => new Date(`${fecha}T00:00:00.000Z`);
/** 1 = lunes … 7 = domingo. */
export const diaIso = (fecha: string) =>
  new Date(`${fecha}T12:00:00Z`).getUTCDay() || 7;

/**
 * Último día (incluido) de una serie que empieza en `inicio`, en fechas de calendario: 7 o 14 días, o hasta un día antes del
 * mismo día del mes siguiente o del subsiguiente. Si ese día no existe (31 de enero + 1 mes), termina con el mes.
 */
export function ultimoDia(inicio: string, periodo: Periodo) {
  if (periodo === 'UNA_SEMANA') return sumarDiasFecha(inicio, 6);
  if (periodo === 'DOS_SEMANAS') return sumarDiasFecha(inicio, 13);
  const [anio, mes, dia] = inicio.split('-').map(Number);
  const meses = periodo === 'UN_MES' ? 1 : 2;
  // Día 0 del mes que sigue al de destino = último día del mes de destino.
  const diasDelDestino = new Date(Date.UTC(anio, mes + meses, 0)).getUTCDate();
  if (dia > diasDelDestino)
    return aFecha(new Date(Date.UTC(anio, mes - 1 + meses, diasDelDestino)));
  return sumarDiasFecha(
    aFecha(new Date(Date.UTC(anio, mes - 1 + meses, dia))),
    -1,
  );
}

/** Días de la serie entre `inicio` y `fin`. Nunca incluye una clase cuya hora ya pasó. */
export function fechasDeSerie(
  serie: { dias: number[]; hora: string },
  inicio: string,
  fin: string,
  ahora: Date,
) {
  const hoy = fechaEnMexico(ahora);
  const fechas: string[] = [];
  for (
    let f = inicio < hoy ? hoy : inicio;
    f <= fin;
    f = sumarDiasFecha(f, 1)
  ) {
    if (
      serie.dias.includes(diaIso(f)) &&
      instanteEnMexico(f, serie.hora) > ahora
    )
      fechas.push(f);
  }
  return fechas;
}

/** Editar y cancelar clases de un negocio pasa en fila: dos «esta y las siguientes» a la vez no se cruzan. */
export async function bloquearClases(
  tx: Prisma.TransactionClient,
  tenantId: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`clases:${tenantId}`}))`;
}
