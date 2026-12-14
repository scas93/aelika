/** Pasos del alta autoservicio que ya existen después de crear el negocio (Tenant.pasoAlta = paso pendiente). */
export const ALTA_PASO_MARCA = 4;
export const ALTA_PASO_VENTA = 5;
export const ALTA_PASO_COBRO = 6;
export const ALTA_PASO_AVISOS = 7;

/** El paso que falta, o `undefined` si el negocio ya terminó lo construido (o nunca pasó por el alta). */
export function pasoAltaPendiente(
  pasoAlta: number | null | undefined,
): number | undefined {
  return pasoAlta === ALTA_PASO_MARCA ||
    pasoAlta === ALTA_PASO_VENTA ||
    pasoAlta === ALTA_PASO_COBRO ||
    pasoAlta === ALTA_PASO_AVISOS
    ? pasoAlta
    : undefined;
}
