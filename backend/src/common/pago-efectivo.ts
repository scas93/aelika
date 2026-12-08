/**
 * Pago en efectivo del checkout de menudeo (`Tenant.aceptaEfectivo`) y mínimo de cobro con tarjeta.
 * Una sola fuente para los códigos y mensajes que usan PublicService (checkout), TenantService (ajuste) y el frontend.
 */

/**
 * Mínimo que Stripe permite cobrar en MXN: 10.00 (tabla de mínimos por moneda de https://docs.stripe.com/currencies).
 * Por debajo, Stripe rechaza el PaymentIntent. Solo se exige en el checkout cuando el negocio NO acepta efectivo (es la única
 * salida del cliente); con efectivo encendido el flujo de tarjeta no cambia.
 */
export const MINIMO_TARJETA_MXN = 10;

/** Códigos estables en el cuerpo del error (`code`): el checkout reacciona a ellos sin depender del texto. */
export const CODIGO_EFECTIVO_NO_DISPONIBLE = 'EFECTIVO_NO_DISPONIBLE';
export const CODIGO_SIN_METODOS_DE_PAGO = 'SIN_METODOS_DE_PAGO';
export const CODIGO_TOTAL_BAJO_MINIMO_TARJETA = 'TOTAL_BAJO_MINIMO_TARJETA';

export const MSG_EFECTIVO_NO_DISPONIBLE =
  'Este negocio ya no acepta pago en efectivo. Elige pago con tarjeta para continuar.';
export const MSG_SIN_METODOS_DE_PAGO =
  'Por ahora este negocio no puede recibir pagos. Intenta más tarde.';
export const MSG_APAGAR_EFECTIVO_SIN_TARJETA =
  'Para dejar de aceptar pago en efectivo primero activa los cobros con tarjeta: sin ellos tus clientes no tendrían cómo pagar.';

export function msgTotalBajoMinimoTarjeta(minimo: number = MINIMO_TARJETA_MXN): string {
  return `Con tarjeta el pedido debe ser de al menos $${minimo.toFixed(2)} MXN. Agrega algo más para continuar.`;
}
