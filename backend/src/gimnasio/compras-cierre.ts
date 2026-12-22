import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { CompraPaqueteModel } from '../../generated/prisma/models/CompraPaquete';
import { fechaEnMexico } from '../common/horario';
import { aDate } from './series';
import { agotada, resolverCompras } from './compras';
import { bloquearFilasDeClase, liquidarDelSocio } from './liquidacion';
import { aBase, alDia } from './recepcion-vista';

export const MSG_YA_CERRADA = (estado: string) =>
  `Esta compra ya está ${estado === 'DESHECHA' ? 'deshecha' : 'anulada'}.`;
export const MSG_USADA =
  'Este paquete ya tiene clases usadas o reservaciones: no se puede deshacer. Usa «Anular por reembolso».';

/**
 * Cierra una compra (deshacer o anular) dentro de una transacción que ya tiene el candado del socio. Es el único camino: lo usan
 * recepción y el reembolso con tarjeta de Pagos. Anular cancela las reservaciones futuras, libera sus lugares y, si hace falta,
 * arranca el paquete en cola.
 */
export async function cerrarCompraEnTx(
  tx: Prisma.TransactionClient,
  quien: { tenantId: string; sub: string },
  inicial: Pick<CompraPaqueteModel, 'id' | 'socioId'>,
  nuevo: 'DESHECHA' | 'ANULADA',
  motivo: string,
  ahora: Date,
) {
  const user = quien;
  const id = inicial.id;
  // Lo que el gimnasio canceló y quedó sin liquidar se cierra antes: así no cuenta como reservación activa.
  await liquidarDelSocio(tx, user.tenantId, inicial.socioId, ahora);
  const filas = await alDia(tx, inicial.socioId, ahora);
  const compra = filas.find((c) => c.id === id)!;
  if (compra.estado !== 'CONFIRMADA')
    throw new ConflictException(MSG_YA_CERRADA(compra.estado));
  if (nuevo === 'DESHECHA' && compra.clasesUsadas > 0)
    throw new ConflictException(MSG_USADA);
  // Deshacer lo bloquea cualquier reservación activa (también con Ilimitado: no hay saldo, cuentan las reservaciones);
  // las canceladas con devolución no estorban. Anular cancela las futuras y libera sus lugares, sin devolver la clase.
  const activas = await tx.reservacion.findMany({
    where: { compraId: id, estado: 'ACTIVA' },
    include: { clase: { select: { inicio: true } } },
    orderBy: { claseId: 'asc' },
  });
  if (nuevo === 'DESHECHA' && activas.length > 0)
    throw new ConflictException(MSG_USADA);
  if (nuevo === 'ANULADA') {
    const futuras = activas.filter((r) => r.clase.inicio > ahora);
    await bloquearFilasDeClase(
      tx,
      user.tenantId,
      futuras.map((r) => r.claseId),
    );
    for (const r of futuras) {
      await tx.reservacion.update({
        where: { id: r.id },
        data: {
          estado: 'CANCELADA',
          resultado: 'COMPRA_ANULADA',
          canceladaAt: ahora,
          canceladaPorId: user.sub,
          canceladaPorOrigen: 'PANEL',
        },
      });
      await tx.clase.updateMany({
        where: { id: r.claseId, ocupados: { gt: 0 } },
        data: { ocupados: { decrement: 1 } },
      });
    }
  }
  const res = resolverCompras(filas.map(aBase), ahora);
  await tx.compraPaquete.update({
    where: { id },
    data: {
      estado: nuevo,
      cerradaAt: ahora,
      cerradaPorId: user.sub,
      motivo,
    },
  });
  // Si ya no queda un paquete vigente con clases y hay uno en cola, este empieza en ese momento (su día 1 es hoy).
  const restantes = resolverCompras(
    filas.filter((c) => c.id !== id).map(aBase),
    ahora,
  );
  if (res.enCola && restantes.vigentes.every(agotada)) {
    await tx.compraPaquete.update({
      where: { id: res.enCola.id },
      data: { inicioDia: aDate(fechaEnMexico(ahora)) },
    });
  }
}
