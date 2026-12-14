// Única definición de «la tarjeta está disponible»: la usan la tienda, el checkout, el alta y Ajustes, para que nunca
// digan cosas distintas. «Conectado» = Stripe tiene los cobros habilitados (los depósitos no cuentan).

export interface DatosMetodosPago {
  aceptaEfectivo: boolean;
  aceptaTarjeta: boolean;
  stripeAccountId: string | null;
  stripeChargesEnabled: boolean;
}

export const stripeConectado = (
  t: Pick<DatosMetodosPago, 'stripeAccountId' | 'stripeChargesEnabled'>,
) => Boolean(t.stripeAccountId) && t.stripeChargesEnabled;

export const tarjetaDisponible = (
  t: Omit<DatosMetodosPago, 'aceptaEfectivo'>,
) => t.aceptaTarjeta && stripeConectado(t);

export const MSG_SIN_METODO_ACTIVO =
  'Deja al menos un método de pago activo. La tarjeta cuenta cuando Stripe habilite tus cobros.';
