/** Pasos del alta autoservicio que ya existen después de crear el negocio (Tenant.pasoAlta = paso pendiente). */
export const ALTA_PASO_MARCA = 4;
export const ALTA_PASO_VENTA = 5;
export const ALTA_PASO_COBRO = 6;
export const ALTA_PASO_AVISOS = 7;

export const ALTA_PASO_PLAN = 8;
export const ALTA_PASO_PUBLICAR = 9;

export const TITULO_PASO: Record<number, string> = {
  [ALTA_PASO_MARCA]: 'Tu marca',
  [ALTA_PASO_VENTA]: 'Cómo vendes',
  [ALTA_PASO_COBRO]: 'Cómo cobras',
  [ALTA_PASO_AVISOS]: 'Cómo te enteras',
  [ALTA_PASO_PLAN]: 'Tu plan',
};

/**
 * El paso que falta, o `undefined` si el negocio ya terminó (o nunca pasó por el alta). Con la tienda ya publicada no quedan
 * pendientes los pasos 8 y 9 (plan y publicar).
 */
export function pasoAltaPendiente(
  pasoAlta: number | null | undefined,
  estadoTienda?: string,
): number | undefined {
  if (pasoAlta == null || pasoAlta < ALTA_PASO_MARCA) return undefined;
  if (pasoAlta > ALTA_PASO_PUBLICAR) return undefined;
  if (pasoAlta >= ALTA_PASO_PLAN && estadoTienda === 'PUBLICADA')
    return undefined;
  return pasoAlta;
}
