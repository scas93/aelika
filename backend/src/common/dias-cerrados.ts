import { ConflictException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { fechaEnMexico, sumarDiasFecha } from './horario';

/**
 * Días cerrados de un negocio de MENUDEO: la misma tabla `dias_sin_entrega` que en mayoreo, con otra regla. Un día cerrado la
 * tienda no abre: ese día no se recibe ningún pedido (ni para otra fecha) y nadie puede agendar para esa fecha. Las fechas son
 * de calendario "YYYY-MM-DD" en America/Mexico_City (`@db.Date` = medianoche UTC). El tenantId lo pone siempre quien llama.
 */

export const CODIGO_DIA_CERRADO = 'DIA_CERRADO';

export interface DiaCerrado {
  fecha: string;
  nota: string | null;
}

const aFecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Fechas cerradas de hoy en adelante, en orden. */
export async function cargarDiasCerrados(
  prisma: PrismaService,
  tenantId: string,
  now = new Date(),
): Promise<DiaCerrado[]> {
  const filas = await prisma.diaSinEntrega.findMany({
    where: { tenantId, fecha: { gte: aFecha(fechaEnMexico(now)) } },
    orderBy: { fecha: 'asc' },
    select: { fecha: true, nota: true },
  });
  return filas.map((f) => ({
    fecha: f.fecha.toISOString().slice(0, 10),
    nota: f.nota,
  }));
}

/** La entrada de `fecha` en la lista, o null si ese día se abre. */
export function diaCerrado(
  dias: DiaCerrado[],
  fecha: string,
): DiaCerrado | null {
  return dias.find((d) => d.fecha === fecha) ?? null;
}

function fechaEnTexto(fecha: string): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
    .format(aFecha(fecha))
    .replace(',', '');
}

const conNota = (nota: string | null) => (nota ? ` (${nota})` : '');

function rechazo(message: string, dia: DiaCerrado) {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code: CODIGO_DIA_CERRADO,
    fecha: dia.fecha,
  });
}

/** Hoy no se abre: no entra ningún pedido. */
export function rechazoHoyCerrado(dia: DiaCerrado): ConflictException {
  return rechazo(
    `Hoy estamos cerrados${conNota(dia.nota)}. No estamos recibiendo pedidos.`,
    dia,
  );
}

/** La fecha elegida para recoger o recibir está cerrada. */
export function rechazoFechaCerrada(dia: DiaCerrado): ConflictException {
  return rechazo(
    `El ${fechaEnTexto(dia.fecha)} estamos cerrados${conNota(dia.nota)}. Elige otra fecha.`,
    dia,
  );
}

/**
 * Rango de `createdAt` que contiene con holgura el día `fecha` en Ciudad de México (sin aritmética de offset): quien lo use
 * debe filtrar después con `fechaEnMexico(createdAt) === fecha`.
 */
export function rangoAmplioDeFecha(fecha: string): { gte: Date; lt: Date } {
  return {
    gte: aFecha(sumarDiasFecha(fecha, -1)),
    lt: aFecha(sumarDiasFecha(fecha, 2)),
  };
}
