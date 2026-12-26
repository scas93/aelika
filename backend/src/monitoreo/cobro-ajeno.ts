import { mensajeSeguro } from './limpiar';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Cobros ajenos (docs/monitoreo.md, «Cobros ajenos»): varios ambientes pueden compartir la cuenta de prueba de Stripe, así que
 * cada uno ve cobros que no son suyos. Solo decide qué se reporta a Sentry; nunca qué se hace con un cobro.
 */

/** `null`: la base respondió que no existe. `undefined`: no se sabe (sin `tenantId` ni `slug`, o la consulta falló). */
export type NegocioDeCobro =
  { slug: string; tipoStorefront: unknown } | null | undefined;

/** Por `tenantId`; el `slug` solo si el cobro no lo trae (dos ambientes repiten slugs, no ids). Nunca lanza. */
export async function buscarNegocioDeCobro(
  prisma: PrismaService,
  metadata: Record<string, string> | null | undefined,
  alFallar: (detalle: string) => void,
): Promise<NegocioDeCobro> {
  const { tenantId, slug } = metadata ?? {};
  if (!tenantId && !slug) return undefined;
  try {
    const negocio = await prisma.tenant.findUnique({
      where: tenantId ? { id: tenantId } : { slug },
      select: { slug: true, tipoStorefront: true },
    });
    return negocio;
  } catch (error) {
    alFallar(mensajeSeguro(error));
    return undefined;
  }
}

/** Solo en modo prueba y solo con la certeza de que el negocio no existe aquí. En modo real no se descarta nada. */
export function esCobroAjeno(
  cobro: { livemode?: boolean },
  negocio: NegocioDeCobro,
): boolean {
  return cobro.livemode === false && negocio === null;
}
