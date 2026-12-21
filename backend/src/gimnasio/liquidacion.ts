import type { Prisma } from '../../generated/prisma/client';
import { aFecha } from './series';
import { ampliarVigencia, diaDeClase } from './reservas';

/**
 * Candados y liquidaciones compartidas por reservar, cancelar, Deshacer/Anular y los cambios de clase del gimnasio.
 *
 * Orden de candados (siempre el mismo, para que nada se cruce): socio (advisory) → filas de clase (por id) → filas de compra.
 * Editar o cancelar una clase toma solo el candado de clases del negocio y las filas de clase: nunca el del socio.
 * Los `tenantId` de los SQL crudos van a mano: la extensión de Prisma no los filtra.
 */

/** Bloquea las filas de esas clases, en orden de id (dos que tomen varias no se esperan en cruz). */
export async function bloquearFilasDeClase(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ids: string[],
) {
  if (ids.length === 0) return;
  const ordenados = [...new Set(ids)].sort();
  await tx.$queryRaw`SELECT id FROM clases WHERE "tenantId" = ${tenantId} AND id = ANY(${ordenados}) ORDER BY id FOR UPDATE`;
}

/** Bloquea las compras confirmadas de un socio (su saldo cambia al reservar y al devolver). */
export async function bloquearComprasDeSocio(
  tx: Prisma.TransactionClient,
  tenantId: string,
  socioId: string,
) {
  await tx.$queryRaw`SELECT id FROM compras_paquete WHERE "tenantId" = ${tenantId} AND "socioId" = ${socioId} ORDER BY id FOR UPDATE`;
}

/**
 * Cierra las reservaciones activas del socio cuya clase el gimnasio canceló: cada una se cancela, la clase vuelve al paquete al
 * que se cobró y su vigencia se amplía. Se puede repetir las veces que haga falta: solo toca reservaciones todavía ACTIVAS y la
 * ampliación es «la fecha mayor», así que un reintento completa lo que faltó sin devolver ni ampliar dos veces.
 * Quien llama ya tiene el candado del socio.
 */
export async function liquidarDelSocio(
  tx: Prisma.TransactionClient,
  tenantId: string,
  socioId: string,
  ahora: Date,
) {
  const pendientes = await tx.reservacion.findMany({
    where: {
      socioId,
      estado: 'ACTIVA',
      clase: { canceladaAt: { not: null } },
    },
    include: { clase: { select: { inicio: true } } },
    orderBy: { claseId: 'asc' },
  });
  if (pendientes.length === 0) return 0;
  await bloquearFilasDeClase(
    tx,
    tenantId,
    pendientes.map((r) => r.claseId),
  );
  await bloquearComprasDeSocio(tx, tenantId, socioId);
  let liquidadas = 0;
  for (const r of pendientes) {
    // Se vuelve a leer con las filas bloqueadas: si alguien la cerró entre tanto, no se repite.
    const actual = await tx.reservacion.findFirst({ where: { id: r.id } });
    if (!actual || actual.estado !== 'ACTIVA') continue;
    await tx.reservacion.update({
      where: { id: r.id },
      data: {
        estado: 'CANCELADA',
        resultado: 'CLASE_CANCELADA',
        canceladaAt: ahora,
        canceladaPorId: null,
        canceladaPorOrigen: null,
      },
    });
    await tx.clase.updateMany({
      where: { id: r.claseId, ocupados: { gt: 0 } },
      data: { ocupados: { decrement: 1 } },
    });
    const compra = await tx.compraPaquete.findFirstOrThrow({
      where: { id: r.compraId },
    });
    if (compra.clasesTotales !== null && compra.clasesUsadas > 0) {
      await tx.compraPaquete.update({
        where: { id: compra.id },
        data: { clasesUsadas: { decrement: 1 } },
      });
      await tx.movimientoClases.create({
        data: {
          socioId,
          compraId: compra.id,
          reservacionId: r.id,
          claseId: r.claseId,
          tipo: 'DEVOLUCION',
          cantidad: 1,
          motivo: 'Clase cancelada por el gimnasio',
        } as never,
      });
    }
    if (compra.inicioDia) {
      const nueva = ampliarVigencia(
        {
          inicioDia: aFecha(compra.inicioDia),
          vigenciaDias: compra.vigenciaDias,
          extendidaHasta: compra.extendidaHasta
            ? aFecha(compra.extendidaHasta)
            : null,
        },
        diaDeClase(r.clase.inicio),
      );
      if (nueva) {
        await tx.compraPaquete.update({
          where: { id: compra.id },
          data: { extendidaHasta: new Date(`${nueva}T00:00:00.000Z`) },
        });
        await tx.movimientoClases.create({
          data: {
            socioId,
            compraId: compra.id,
            reservacionId: r.id,
            claseId: r.claseId,
            tipo: 'EXTENSION',
            cantidad: 0,
            extendidaHasta: new Date(`${nueva}T00:00:00.000Z`),
            motivo: 'Clase cancelada por el gimnasio',
          } as never,
        });
      }
    }
    liquidadas += 1;
  }
  return liquidadas;
}

/** Los socios con reservaciones activas en esas clases (ya canceladas) que aún no se liquidan. */
export async function sociosPendientes(
  tx: Prisma.TransactionClient,
  claseIds: string[],
) {
  if (claseIds.length === 0) return [];
  const filas = await tx.reservacion.findMany({
    where: {
      claseId: { in: claseIds },
      estado: 'ACTIVA',
      clase: { canceladaAt: { not: null } },
    },
    select: { socioId: true },
    distinct: ['socioId'],
  });
  return filas.map((f) => f.socioId);
}
