import type { Prisma } from '../../generated/prisma/client';
import type { CompraPaqueteModel } from '../../generated/prisma/models/CompraPaquete';
import { fechaEnMexico, horaActualMexico, sumarDiasFecha } from '../common/horario';
import { aFecha } from './series';
import {
  estadoDelSocio,
  finEfectivo,
  resolverCompras,
  type CompraBase,
  type Resolucion,
} from './compras';

export const PRISMA_UNIQUE = 'P2002';

export const aBase = (c: CompraPaqueteModel): CompraBase => ({
  id: c.id,
  estado: c.estado,
  inicioDia: c.inicioDia ? aFecha(c.inicioDia) : null,
  vigenciaDias: c.vigenciaDias,
  clasesTotales: c.clasesTotales,
  clasesUsadas: c.clasesUsadas,
  confirmadaAt: c.confirmadaAt,
  extendidaHasta: c.extendidaHasta ? aFecha(c.extendidaHasta) : null,
  esPrueba: c.esPrueba,
});

/** Operaciones sobre un socio van en fila (dos operadores a la vez no rompen «un activo y uno en cola»). Orden de bloqueo: teléfono → socio. */
export async function bloquearSocio(
  tx: Prisma.TransactionClient,
  tenantId: string,
  socioId: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`socio:${tenantId}:${socioId}`}))`;
}

/** Crear un socio o cambiarle el teléfono: los dos pasan en fila por teléfono. */
export async function bloquearTelefono(
  tx: Prisma.TransactionClient,
  tenantId: string,
  telefono: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`socio-tel:${tenantId}:${telefono}`}))`;
}

/** Guarda la entrada a la cola que ya tocaba (si la hay) y devuelve las compras al día. */
export async function alDia(
  tx: Prisma.TransactionClient,
  socioId: string,
  ahora: Date,
) {
  let filas = await tx.compraPaquete.findMany({
    where: { socioId },
    orderBy: [{ confirmadaAt: 'asc' }, { id: 'asc' }],
  });
  const { promocion } = resolverCompras(filas.map(aBase), ahora);
  if (promocion) {
    await tx.compraPaquete.update({
      where: { id: promocion.id },
      data: { inicioDia: new Date(`${promocion.inicioDia}T00:00:00.000Z`) },
    });
    filas = await tx.compraPaquete.findMany({
      where: { socioId },
      orderBy: [{ confirmadaAt: 'asc' }, { id: 'asc' }],
    });
  }
  return filas;
}

export type NombresDeUsuario = Map<string, string>;

export function aCompraVista(
  c: CompraPaqueteModel,
  res: Resolucion,
  nombres: NombresDeUsuario,
) {
  const v = res.estadoDe(c.id)!;
  const restantes =
    c.clasesTotales === null
      ? null
      : Math.max(0, c.clasesTotales - c.clasesUsadas);
  return {
    id: c.id,
    paquete: c.nombrePaquete,
    precio: c.precio.toFixed(2),
    clasesTotales: c.clasesTotales,
    clasesUsadas: c.clasesUsadas,
    clasesRestantes: restantes,
    vigenciaDias: c.vigenciaDias,
    /** Etapa 5a: «En línea» = pagada con tarjeta por el propio socio; «Recepción» = la registró el personal. */
    origen: c.origen,
    esPrueba: c.esPrueba,
    estado: v.estado,
    inicioDia: v.inicioDia,
    finDia: v.finDia,
    // En cola no hay fecha fija: puede empezar antes si el activo se agota.
    empiezaComoMaximoEl:
      // Con la ampliación por clases canceladas: el último fin de los paquetes vigentes + 1.
      v.estado === 'EN_COLA' && res.vigentes.length > 0
        ? sumarDiasFecha(
            res.vigentes.map((x) => finEfectivo(x)).sort().at(-1)!,
            1,
          )
        : null,
    /** Fin de vigencia ampliado por clases canceladas por el gimnasio; null = sin ampliación que se note. */
    vigenciaExtendidaHasta:
      v.inicioDia &&
      c.extendidaHasta &&
      aFecha(c.extendidaHasta) >
        sumarDiasFecha(v.inicioDia, c.vigenciaDias - 1)
        ? aFecha(c.extendidaHasta)
        : null,
    confirmadaEl: fechaEnMexico(c.confirmadaAt),
    confirmadaHora: horaActualMexico(c.confirmadaAt),
    confirmadaPor: nombres.get(c.confirmadaPorId) ?? null,
    cierre: c.cerradaAt
      ? {
          fecha: fechaEnMexico(c.cerradaAt),
          motivo: c.motivo,
          por: c.cerradaPorId ? (nombres.get(c.cerradaPorId) ?? null) : null,
        }
      : null,
  };
}

/** Lo que muestra la lista y el detalle del socio: su estado y su paquete actual (o el último que tuvo). */
export function aPaqueteActual(res: Resolucion, compras: CompraPaqueteModel[]) {
  const c = res.activa ?? res.ultima;
  if (!c) return null;
  // Con dos paquetes vigentes se muestra el saldo de los dos juntos.
  const vigentes = res.vigentes.length > 0 ? res.vigentes : [c];
  const ilimitado = vigentes.some((v) => v.clasesTotales === null);
  return {
    id: c.id,
    nombre: compras.find((x) => x.id === c.id)?.nombrePaquete ?? '',
    clasesRestantes: ilimitado
      ? null
      : vigentes.reduce(
          (n, v) => n + Math.max(0, v.clasesTotales! - v.clasesUsadas),
          0,
        ),
    ilimitado,
    venceEl: finEfectivo(c),
  };
}

export function estadoYResolucion(
  compras: CompraPaqueteModel[],
  ahora: Date,
  tieneReservasPorVenir = false,
) {
  const res = resolverCompras(compras.map(aBase), ahora);
  return { res, estado: estadoDelSocio(res, ahora, tieneReservasPorVenir) };
}
