import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { SolicitudPaqueteModel } from '../../generated/prisma/models/SolicitudPaquete';
import type { CompraPaqueteModel } from '../../generated/prisma/models/CompraPaquete';
import { fechaEnMexico, sumarDiasFecha } from '../common/horario';
import { aDate, aFecha } from './series';
import { decidirCompra, resolverCompras, type Decision } from './compras';
import { aBase, alDia } from './recepcion-vista';

/**
 * Solicitudes de paquete (docs/gimnasio.md, «Pedir un paquete»): el socio pide, recepción confirma o descarta. No son compras.
 * «Caducada» no se guarda ni la escribe ningún proceso: es una PENDIENTE cuyo último día ya pasó.
 */

/** El día de la solicitud es el día 1; caduca al final del día 3 (Ciudad de México). */
export const DIAS_SOLICITUD = 3;

export const ultimoDiaDeSolicitud = (dia: string) =>
  sumarDiasFecha(dia, DIAS_SOLICITUD - 1);

export const estaViva = (
  s: Pick<SolicitudPaqueteModel, 'estado' | 'ultimoDia'>,
  ahora: Date,
) => s.estado === 'PENDIENTE' && fechaEnMexico(ahora) <= aFecha(s.ultimoDia);

export const MSG_SOLICITUD_NO_ENCONTRADA = 'Solicitud no encontrada';

export function conflicto(code: string, message: string, extra: object = {}) {
  return new ConflictException({ statusCode: 409, code, message, ...extra });
}

export const aSolicitud = (s: SolicitudPaqueteModel) => ({
  id: s.id,
  paqueteId: s.paqueteId,
  paquete: s.nombrePaquete,
  precio: s.precio.toFixed(2),
  clases: s.clases,
  vigenciaDias: s.vigenciaDias,
  pidioEl: aFecha(s.diaSolicitud),
  pagarAntesDel: aFecha(s.ultimoDia),
});

/** La pendiente vigente del socio, o null. */
export async function pendienteViva(
  tx: Prisma.TransactionClient,
  socioId: string,
  ahora: Date,
) {
  const s = await tx.solicitudPaquete.findFirst({
    where: { pendienteDe: socioId },
  });
  return s && estaViva(s, ahora) ? s : null;
}

/**
 * Las reglas de una compra nueva, iguales en recepción, al pedir y al confirmar: cola llena y límite por persona. Devuelve si
 * se activaría hoy o quedaría en cola; si no procede, lanza 409 con el motivo. `nombreSocio` null = el texto le habla al socio.
 */
export async function revisarCompra(
  tx: Prisma.TransactionClient,
  socioId: string,
  paquete: { id: string; nombre: string; limitePorPersona: number | null },
  nombreSocio: string | null,
  ahora: Date,
): Promise<Exclude<Decision, { tipo: 'RECHAZAR' }>> {
  const filas = await alDia(tx, socioId, ahora);
  return revisarConCompras(filas, paquete, nombreSocio, ahora);
}

/** Lo mismo sin escribir nada (para listar). `filas`: todas las compras del socio. */
export function revisarConCompras(
  filas: CompraPaqueteModel[],
  paquete: { id: string; nombre: string; limitePorPersona: number | null },
  nombreSocio: string | null,
  ahora: Date,
): Exclude<Decision, { tipo: 'RECHAZAR' }> {
  const decision = decidirCompra(
    resolverCompras(filas.map(aBase), ahora),
    ahora,
  );
  if (decision.tipo === 'RECHAZAR')
    throw conflicto(
      'COLA_LLENA',
      nombreSocio === null
        ? 'Ya tienes un paquete activo y otro en cola. Cuando termine el activo podrás pedir otro.'
        : `${nombreSocio} ya tiene un paquete activo y otro en cola. Cuando termine el activo se podrá vender otro.`,
    );
  if (paquete.limitePorPersona !== null) {
    // De por vida en el gimnasio y por paquete: cuentan las confirmadas y las anuladas por reembolso; una deshecha no.
    const compradas = filas.filter(
      (c) => c.paqueteId === paquete.id && c.estado !== 'DESHECHA',
    ).length;
    if (compradas >= paquete.limitePorPersona) {
      const veces = `${paquete.limitePorPersona} ${paquete.limitePorPersona === 1 ? 'compra' : 'compras'}`;
      throw conflicto(
        'LIMITE_POR_PERSONA',
        `«${paquete.nombre}» tiene un límite de ${veces} por persona y ${nombreSocio === null ? 'ya lo alcanzaste' : `${nombreSocio} ya lo alcanzó`}.`,
      );
    }
  }
  return decision;
}

/**
 * Confirma el pago: crea la compra con lo que el socio vio al pedir y cierra la solicitud. Quien llama ya tiene el candado del
 * socio y comprobó que la solicitud está viva; el `updateMany` condicionado y la llave única son la segunda defensa.
 */
export async function confirmarEnTx(
  tx: Prisma.TransactionClient,
  s: SolicitudPaqueteModel,
  porId: string,
  nombreSocio: string,
  ahora: Date,
  llave = `solicitud:${s.id}`,
) {
  // El límite es el que tiene hoy el paquete (igual que en recepción); nombre y precio, los de la solicitud.
  const paquete = await tx.paquete.findFirst({ where: { id: s.paqueteId } });
  if (!paquete) throw new NotFoundException('Paquete no encontrado');
  const decision = await revisarCompra(
    tx,
    s.socioId,
    {
      id: paquete.id,
      nombre: s.nombrePaquete,
      limitePorPersona: paquete.limitePorPersona,
    },
    nombreSocio,
    ahora,
  );
  const compra = await tx.compraPaquete.create({
    data: {
      socioId: s.socioId,
      paqueteId: s.paqueteId,
      llave,
      origen: 'RECEPCION',
      nombrePaquete: s.nombrePaquete,
      precio: s.precio,
      clasesTotales: s.clases,
      vigenciaDias: s.vigenciaDias,
      inicioDia: decision.tipo === 'ACTIVAR' ? aDate(decision.inicioDia) : null,
      confirmadaAt: ahora,
      confirmadaPorId: porId,
    } as never,
  });
  const { count } = await tx.solicitudPaquete.updateMany({
    where: { id: s.id, estado: 'PENDIENTE' },
    data: {
      estado: 'CONFIRMADA',
      pendienteDe: null,
      compraId: compra.id,
      resueltaAt: ahora,
      resueltaPorId: porId,
      resueltaPorOrigen: 'PANEL',
    },
  });
  if (count !== 1)
    throw conflicto('SOLICITUD_CAMBIO', 'Esta solicitud ya no está pendiente.');
  return compra;
}
