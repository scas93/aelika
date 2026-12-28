import { HttpException } from '@nestjs/common';
import type Stripe from 'stripe';
import type { Prisma } from '../../generated/prisma/client';
import type { CompraPaqueteModel } from '../../generated/prisma/models/CompraPaquete';
import { conflicto, revisarConCompras } from './solicitudes';
import type { Decision } from './compras';

/**
 * Pago con tarjeta de un paquete (docs/gimnasio.md, «Pago con tarjeta»). Reglas puras y constantes; el servicio que cobra,
 * confirma y reembolsa vive en `pagos-gimnasio.service.ts`.
 */

/** Marca que lleva cada cobro del gimnasio en los metadatos del PaymentIntent: así el webhook compartido lo reconoce. */
export const METADATO_TIPO = 'aelikaTipo';
export const TIPO_COBRO_GIMNASIO = 'GIMNASIO_PAQUETE';

/** Un intento sin pagar se cancela a las 2 horas y no cuenta en nada. */
export const HORAS_INTENTO = 2;
export const MINIMO_TARJETA = 10;

/**
 * Lo que Aelika retiene de un cobro (`application_fee_amount`) en los gimnasios cuyo precio ya incluye la comisión de Stripe
 * (`GIMNASIO_COMISION_SLUGS`): la tarifa de tarjeta nacional en México, 3.6 % + $3 más IVA, sobre lo cobrado. En centavos.
 * Para los demás, `undefined`: el gimnasio recibe todo y la comisión la paga Aelika.
 */
export function comisionRetenida(
  slug: string,
  centavos: number,
  slugs = process.env.GIMNASIO_COMISION_SLUGS,
): number | undefined {
  const incluidos = (slugs ?? '').split(',').map((s) => s.trim());
  if (!incluidos.includes(slug)) return undefined;
  return Math.round((centavos * 0.036 + 300) * 1.16);
}

/** Si el cobro retuvo comisión, al reembolsarlo se le devuelve al gimnasio: si no, la pondría él. */
export async function devolverComision(
  stripe: Stripe,
  paymentIntentId: string,
): Promise<{ refund_application_fee?: true }> {
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
  return pi?.application_fee_amount ? { refund_application_fee: true } : {};
}

export const MSG_TARJETA_NO_DISPONIBLE =
  'Pago con tarjeta no disponible por ahora.';
export const MSG_PRUEBA_YA_USADA =
  'La clase de prueba es para quien aún no ha tenido un paquete, y tú ya tuviste uno.';
export const MSG_PRUEBA_SIN_VERIFICAR =
  'Verifica tu teléfono con el código para comprar la clase de prueba.';
export const MSG_INTENTO_CADUCADO =
  'Tu intento de pago caducó. No se hizo ningún cargo; vuelve a intentarlo.';
export const MSG_ANULAR_TARJETA =
  'Esta compra se pagó con tarjeta: no se puede deshacer ni anular así. Usa «Reembolsar» (desde Pagos o la ficha del socio).';
export const MSG_REEMBOLSO_AUTOMATICO =
  'Te reembolsamos tu pago. Recibirás el dinero en tu tarjeta en unos días.';

export type MotivoReembolso =
  | 'COLA_LLENA'
  | 'LIMITE_POR_PERSONA'
  | 'PRUEBA_NO_VALIDA'
  | 'PAQUETE_NO_DISPONIBLE'
  | 'MONTO_DISTINTO';

/** Lo que se le explica al socio cuando el pago se reembolsó solo. */
export const MENSAJE_POR_MOTIVO: Record<MotivoReembolso, string> = {
  COLA_LLENA:
    'Tu pago llegó, pero ya tenías un paquete activo y otro en cola, así que no se pudo activar este.',
  LIMITE_POR_PERSONA:
    'Tu pago llegó, pero ya alcanzaste el límite de compras de este paquete.',
  PRUEBA_NO_VALIDA:
    'Tu pago llegó, pero la clase de prueba ya no estaba disponible para ti.',
  PAQUETE_NO_DISPONIBLE:
    'Tu pago llegó, pero este paquete ya no está disponible.',
  MONTO_DISTINTO:
    'Tu pago llegó con un monto distinto al del paquete, así que lo devolvimos.',
};

const CODIGOS_CHOQUE = new Set<MotivoReembolso>([
  'COLA_LLENA',
  'LIMITE_POR_PERSONA',
  'PRUEBA_NO_VALIDA',
]);

/** El código de un 409 de las reglas de compra (`conflicto`), o null si el error es de otra cosa. */
export function codigoDeConflicto(e: unknown): MotivoReembolso | null {
  if (!(e instanceof HttpException)) return null;
  const cuerpo = e.getResponse();
  const code =
    typeof cuerpo === 'object' ? (cuerpo as { code?: string }).code : undefined;
  // «Prueba ya usada» es el mismo choque que «prueba no válida» para quien compra.
  if (code === 'PRUEBA_YA_USADA') return 'PRUEBA_NO_VALIDA';
  return code && CODIGOS_CHOQUE.has(code as MotivoReembolso)
    ? (code as MotivoReembolso)
    : null;
}

/**
 * La clase de prueba solo la compra quien nunca tuvo un paquete confirmado (una deshecha no cuenta: fue un error de captura),
 * con el teléfono verificado por código.
 */
export function exigirPruebaElegible(
  compras: Pick<CompraPaqueteModel, 'estado'>[],
  telefonoVerificadoAt: Date | null,
) {
  if (!telefonoVerificadoAt)
    throw conflicto('PRUEBA_NO_VALIDA', MSG_PRUEBA_SIN_VERIFICAR);
  if (compras.some((c) => c.estado !== 'DESHECHA'))
    throw conflicto('PRUEBA_YA_USADA', MSG_PRUEBA_YA_USADA);
}

export const esPruebaElegible = (
  compras: Pick<CompraPaqueteModel, 'estado'>[],
  telefonoVerificadoAt: Date | null,
) => {
  try {
    exigirPruebaElegible(compras, telefonoVerificadoAt);
    return true;
  } catch {
    return false;
  }
};

/**
 * Las reglas de una compra con tarjeta, iguales al crear el intento y al confirmar el pago: elegibilidad de la prueba, cola
 * llena y límite por persona. La prueba nunca queda en cola. Lanza 409 con el motivo.
 */
export function revisarCompraConTarjeta(
  compras: CompraPaqueteModel[],
  paquete: {
    id: string;
    nombre: string;
    limitePorPersona: number | null;
    esPrueba: boolean;
  },
  telefonoVerificadoAt: Date | null,
  ahora: Date,
): Exclude<Decision, { tipo: 'RECHAZAR' }> {
  if (paquete.esPrueba) exigirPruebaElegible(compras, telefonoVerificadoAt);
  const decision = revisarConCompras(compras, paquete, null, ahora);
  if (paquete.esPrueba && decision.tipo !== 'ACTIVAR')
    throw conflicto('PRUEBA_NO_VALIDA', MENSAJE_POR_MOTIVO.PRUEBA_NO_VALIDA);
  return decision;
}

export type TxCliente = Prisma.TransactionClient;
