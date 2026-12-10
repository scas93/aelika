import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { EstadoPago, TipoOrden } from '../../generated/prisma/client';
import { reportar } from './monitoreo';

/** Cuánto hacia atrás se revisa (por fecha de creación del PaymentIntent). */
export const VENTANA_REVISION_MS = 72 * 60 * 60 * 1000;
/** Margen para que el webhook llegue antes de dar el cobro por no confirmado. */
export const GRACIA_WEBHOOK_MS = 5 * 60 * 1000;
/** Un mismo cobro sin confirmar se vuelve a reportar cada hora (con holgura sobre la revisión de cada 10 min). */
const RECORDATORIO_MS = 55 * 60 * 1000;

/**
 * Compara contra Stripe: cobros exitosos de la tienda cuyo pedido no quedó PAGADO (el webhook no llegó o falló).
 * SOLO LECTURA: reporta, nunca corrige datos. Ver docs/monitoreo.md.
 */
@Injectable()
export class RevisionCobrosService {
  private readonly logger = new Logger(RevisionCobrosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
  ) {}

  async revisar(ahora: Date = new Date()): Promise<{ revisados: number; sinConfirmar: number }> {
    let revisados = 0;
    let sinConfirmar = 0;
    const cobros = this.stripeService.client.paymentIntents.list({
      created: { gte: Math.floor((ahora.getTime() - VENTANA_REVISION_MS) / 1000) },
      expand: ['data.latest_charge'],
      limit: 100,
    });

    for await (const pi of cobros) {
      const { orderId, slug } = pi.metadata ?? {};
      // Sin orderId no es un cobro de la tienda.
      if (pi.status !== 'succeeded' || !orderId) continue;
      const cargo = typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
      const cobradoMs = (cargo?.created ?? pi.created) * 1000;
      if (ahora.getTime() - cobradoMs < GRACIA_WEBHOOK_MS) continue;
      revisados++;

      const pedido = await this.prisma.order.findFirst({
        where: { stripePaymentIntentId: pi.id, tipo: TipoOrden.B2C },
        select: { id: true, estadoPago: true },
      });
      if (pedido && (pedido.estadoPago === EstadoPago.PAGADO || pedido.estadoPago === EstadoPago.REEMBOLSADO)) continue;

      sinConfirmar++;
      const situacion = pedido ? `el pedido sigue en ${pedido.estadoPago}` : 'no existe el pedido';
      this.logger.error(`Cobro sin pedido confirmado: PaymentIntent ${pi.id} (pedido=${orderId}), ${situacion}`);
      reportar(new Error(`Cobro sin pedido confirmado: ${situacion} (PaymentIntent ${pi.id})`), {
        paso: 'cobro_sin_pedido',
        clave: orderId,
        negocio: slug,
        pedidoId: orderId,
        cadaMs: RECORDATORIO_MS,
      });
    }

    return { revisados, sinConfirmar };
  }
}
