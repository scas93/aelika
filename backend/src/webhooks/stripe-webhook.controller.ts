import { BadRequestException, Controller, Headers, HttpCode, Logger, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type Stripe from 'stripe';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { NotificacionesQueueService } from '../notificaciones/queue/notificaciones-queue.service';
import { recalcularContadoresCliente } from '../clientes/cliente-contadores';
import { PublicService } from '../public/public.service';
import { PagosGimnasioService, esCobroDeGimnasio } from '../gimnasio/pagos-gimnasio.service';
import { ReembolsosGimnasioService } from '../gimnasio/reembolsos-gimnasio.service';
import { EstadoPago, NotificacionEvento } from '../../generated/prisma/client';
import { mensajeSeguro } from '../monitoreo/limpiar';
import { marcarReportado, reportar } from '../monitoreo/monitoreo';
import { buscarNegocioDeCobro, esCobroAjeno } from '../monitoreo/cobro-ajeno';
import {
  SOLO_SOPORTADOS,
  TIPOS_COMERCIO,
  admiteTipo,
  reportarTipoNoSoportado,
  TIPOS_ORDEN_SOPORTADOS,
} from '../common/tipo-negocio';

// Capability-status events for both configurations we request on account
// creation (see TenantService.createOrContinueStripeAccount) — card_payments
// lives under `merchant`, stripe_balance (transfers/payouts) lives under
// `recipient`. Any other thin event type is ignored.
const RELEVANT_THIN_EVENT_TYPES = new Set([
  'v2.core.account[configuration.merchant].capability_status_updated',
  'v2.core.account[configuration.recipient].capability_status_updated',
]);

// @Public() — Stripe calls this directly, no JWT/session. Authenticity comes
// entirely from the stripe-signature header verified below against
// STRIPE_WEBHOOK_SECRET, not from any Nest guard.
@Public()
@Controller('webhooks')
export class StripeWebhookController {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
    private readonly notificacionesQueueService: NotificacionesQueueService,
    private readonly publicService: PublicService,
    private readonly pagosGimnasio: PagosGimnasioService,
    private readonly reembolsosGimnasio: ReembolsosGimnasioService,
  ) {}

  private readonly logger = new Logger(StripeWebhookController.name);

  /**
   * Needs the raw (unparsed) request body to verify Stripe's signature — see
   * `rawBody: true` in main.ts, which preserves it as `req.rawBody` without
   * disabling the global JSON body-parser for every other route.
   *
   * This single endpoint receives two different event shapes on the same
   * Stripe account: v2 "thin" events (Connect account capability updates —
   * our connected accounts are v2, see CLAUDE.md) and classic v1 events
   * (PaymentIntent — still a v1-style resource with full-snapshot events).
   * `webhooks.constructEventAsync` throws on a v2 thin payload by design
   * ("You passed a thin event notification to a function that expects a
   * webhook"), and `parseEventNotificationAsync` is the mirror image for v1
   * payloads — so classic is tried first and thin is the fallback. Each is a
   * separate Event Destination in Stripe with its own signing secret
   * (STRIPE_WEBHOOK_SECRET for classic, STRIPE_WEBHOOK_SECRET_V2 for thin) —
   * they are never interchangeable outside of a shared `stripe listen`
   * session in local dev.
   */
  @Post('stripe')
  @HttpCode(200)
  async handleStripeWebhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature?: string) {
    if (!signature || !req.rawBody) {
      throw new BadRequestException('Falta la firma del webhook');
    }

    const webhookSecret = this.configService.getOrThrow<string>('STRIPE_WEBHOOK_SECRET');
    const webhookSecretV2 = this.configService.getOrThrow<string>('STRIPE_WEBHOOK_SECRET_V2');

    // La verificación de la firma y el procesamiento van en `try` separados: un fallo al procesar un evento auténtico
    // no es una firma inválida (responde 500, Stripe reintenta, y queda registrado con su causa real).
    let event: Stripe.Event | null = null;
    try {
      event = await this.stripeService.client.webhooks.constructEventAsync(req.rawBody, signature, webhookSecret);
    } catch (error) {
      // Expected for a v2 thin payload (wrong shape for this verifier) as
      // much as for an actually-wrong secret — logged so the two are
      // distinguishable if the thin attempt below also ends up failing.
      this.logger.debug(`Classic (v1) webhook verification failed, trying thin (v2): ${mensajeSeguro(error)}`);
    }

    if (event) {
      const clasico = event;
      const objeto = clasico.data?.object as { metadata?: Record<string, string> } | undefined;
      await this.procesar(clasico.type, objeto?.metadata, () => this.handleClassicEvent(clasico));
      return { received: true };
    }

    let notification: Stripe.V2.Core.EventNotification;
    try {
      notification = await this.stripeService.client.parseEventNotificationAsync(req.rawBody, signature, webhookSecretV2);
    } catch (error) {
      this.logger.warn(`Thin (v2) webhook verification also failed: ${mensajeSeguro(error)}`);
      reportar(new Error(`Webhook de Stripe con firma inválida: ${mensajeSeguro(error)}`), {
        paso: 'webhook_stripe',
        clave: 'firma',
      });
      throw new BadRequestException('Firma de webhook inválida');
    }

    await this.procesar(notification.type, undefined, () => this.handleThinEvent(notification));
    return { received: true };
  }

  private async procesar(tipo: string, metadata: Record<string, string> | undefined, accion: () => Promise<void>) {
    try {
      await accion();
    } catch (error) {
      this.logger.error(`No se pudo procesar el evento ${tipo} de Stripe: ${mensajeSeguro(error)}`);
      reportar(error, {
        paso: 'webhook_stripe',
        clave: `procesar ${tipo}`,
        negocio: metadata?.slug,
        pedidoId: metadata?.orderId,
      });
      throw marcarReportado(error);
    }
  }

  /** PaymentIntent events (metodoPago = TARJETA) — see PublicService.createOrder. */
  private async handleClassicEvent(event: Stripe.Event) {
    // Reembolsos y disputas: hoy solo le interesan al gimnasio, que reconoce sus cobros por el PaymentIntent. Con cualquier otro
    // cobro no pasa nada, como antes.
    if (
      event.type === 'charge.refunded' ||
      event.type === 'charge.dispute.created' ||
      event.type === 'charge.dispute.closed'
    ) {
      await this.reembolsosGimnasio.procesarEventoDeCargo(
        event.type,
        event.data.object,
      );
      return;
    }
    // Un cobro de un paquete de gimnasio (lo dicen los metadatos del PaymentIntent) sigue su propio camino: no toca pedidos,
    // Payment ni Cliente. Todo lo demás sigue exactamente como antes.
    if (event.type.startsWith('payment_intent.')) {
      const cobro = event.data.object as Stripe.PaymentIntent;
      if (esCobroDeGimnasio(cobro)) {
        await this.pagosGimnasio.procesarEvento(event.type, cobro);
        return;
      }
    }
    if (
      event.type !== 'payment_intent.succeeded' &&
      event.type !== 'payment_intent.payment_failed' &&
      event.type !== 'payment_intent.processing'
    ) {
      return;
    }

    const paymentIntent = event.data.object as Stripe.PaymentIntent;

    if (event.type === 'payment_intent.processing') {
      // Refleja el pago async de Stripe que todavía no se resuelve. Solo
      // transiciona desde el PENDIENTE inicial — si el pedido ya se
      // resolvió (PAGADO/FALLIDO) para cuando llega este evento fuera de
      // orden, no debe regresarlo a un estado intermedio. Nunca dispara
      // ninguna notificación por sí solo (ver criterios de aceptación).
      await this.prisma.order.updateMany({
        where: {
          stripePaymentIntentId: paymentIntent.id,
          estadoPago: EstadoPago.PENDIENTE,
          ...SOLO_SOPORTADOS,
        },
        data: { estadoPago: EstadoPago.PROCESANDO },
      });
      await this.avisarSiNoSoportado(paymentIntent);
      return;
    }

    const estadoPago = event.type === 'payment_intent.succeeded' ? EstadoPago.PAGADO : EstadoPago.FALLIDO;

    // El `estadoPago: { not: PAGADO }` en el where hace dos cosas a la vez:
    // 1) idempotencia — si Stripe reenvía el mismo "succeeded", la segunda
    //    entrega encuentra el pedido ya PAGADO, count sale 0, y no se
    //    vuelve a disparar PEDIDO_RECIBIDO/PAGO_CONFIRMADO abajo.
    // 2) protege un pago ya exitoso de un "payment_failed" fuera de orden
    //    para el mismo PaymentIntent — nunca lo regresa a FALLIDO.
    // count 0 también cubre, igual que antes, un PaymentIntent que no
    // pertenece a ningún pedido (ej. uno ajeno en la cuenta de la
    // plataforma) — mismo "ignora, responde 200" de siempre.
    const { count } = await this.prisma.order.updateMany({
      where: {
        stripePaymentIntentId: paymentIntent.id,
        estadoPago: { not: EstadoPago.PAGADO },
        ...SOLO_SOPORTADOS,
      },
      data: { estadoPago },
    });

    if (event.type === 'payment_intent.payment_failed') {
      // Rechazo esperado (tarjeta rechazada, fondos, etc.): queda en el log, no alerta.
      this.logger.log(
        `Pago rechazado pedido=${paymentIntent.metadata?.orderId ?? '-'} negocio=${paymentIntent.metadata?.slug ?? '-'} ` +
          `código=${paymentIntent.last_payment_error?.code ?? '-'}`,
      );
    }

    if (count === 0) {
      // Un cobro de un pedido o negocio de tipo no soportado no se procesa: se registra y se alerta, sin actuar.
      if (await this.avisarSiNoSoportado(paymentIntent)) return;
      if (estadoPago === EstadoPago.PAGADO) await this.avisarSiNoHayPedido(paymentIntent);
      return;
    }

    // Best-effort audit trail — never let a Payment write fail the webhook.
    // Stripe expects a fast 200 and retries on anything else, so a broken
    // insert here must not undo the Order update above.
    try {
      await this.createPaymentRecord(paymentIntent, estadoPago);
    } catch (error) {
      this.fallo('No se pudo crear el registro de Payment', error, paymentIntent, 'webhook_stripe');
    }

    // PAGADO: el pedido pasa a contar en los contadores del Cliente. Best-effort, igual
    // que el Payment de arriba — nunca debe tumbar el 200 que Stripe espera. FALLIDO no
    // cambia ningún conteo (el pedido nunca contó).
    if (estadoPago === EstadoPago.PAGADO) {
      await this.recalcularCliente(paymentIntent);
    }

    // FALLIDO: de cara al negocio este pedido nunca "existió" — no se
    // dispara ninguna notificación (ni PEDIDO_RECIBIDO ni PAGO_CONFIRMADO).
    if (estadoPago === EstadoPago.PAGADO) {
      await this.encolarPagoConfirmado(paymentIntent);
      await this.encolarPedidoRecibido(paymentIntent);
    }
  }

  /**
   * Solo se llama cuando ningún pedido soportado coincidió con el cobro. Si el pedido existe pero es de un tipo de orden o de
   * negocio no soportado, queda en el log y en el monitoreo (una vez por negocio cada pocas horas) y devuelve true: el webhook no
   * toca ese pedido, no crea Payment, no recalcula el cliente ni encola avisos. Best-effort: nunca lanza ni tumba el 200 de Stripe.
   */
  private async avisarSiNoSoportado(
    paymentIntent: Stripe.PaymentIntent,
  ): Promise<boolean> {
    try {
      const pedido = await this.prisma.order.findFirst({
        where: { stripePaymentIntentId: paymentIntent.id },
        select: {
          id: true,
          tipo: true,
          tenant: { select: { slug: true, tipoStorefront: true } },
        },
      });
      if (!pedido) return false;
      const soportado =
        (TIPOS_ORDEN_SOPORTADOS as readonly string[]).includes(pedido.tipo) &&
        admiteTipo(pedido.tenant.tipoStorefront, TIPOS_COMERCIO);
      if (soportado) return false;
      this.logger.error(
        `Cobro de un pedido de tipo no soportado: PaymentIntent ${paymentIntent.id} (pedido=${pedido.id}) no procesado`,
      );
      reportarTipoNoSoportado(
        'webhook de Stripe',
        pedido.tenant.slug,
        `${pedido.tenant.tipoStorefront}/${pedido.tipo}`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `No se pudo verificar el tipo del pedido del PaymentIntent ${paymentIntent.id}: ${mensajeSeguro(error)}`,
      );
      return false;
    }
  }

  /**
   * count = 0 en un `succeeded` es normal si el pedido ya estaba PAGADO (reenvío). Si el cobro es nuestro (lleva
   * orderId) y ningún pedido lo tiene, se cobró sin pedido.
   */
  private async avisarSiNoHayPedido(paymentIntent: Stripe.PaymentIntent) {
    const { orderId, slug } = paymentIntent.metadata ?? {};
    if (!orderId) return;
    try {
      const existe = await this.prisma.order.findFirst({
        where: { stripePaymentIntentId: paymentIntent.id },
        select: { id: true },
      });
      if (existe) return;
      const negocio = await buscarNegocioDeCobro(
        this.prisma,
        paymentIntent.metadata,
        (detalle) =>
          this.logger.warn(
            `No se pudo resolver el negocio del PaymentIntent ${paymentIntent.id}: ${detalle}`,
          ),
      );
      if (esCobroAjeno(paymentIntent, negocio)) {
        this.logger.log(
          `Cobro de prueba ajeno (su negocio no existe aquí): PaymentIntent ${paymentIntent.id}, no se reporta`,
        );
        return;
      }
      this.logger.error(`Cobro exitoso sin pedido: PaymentIntent ${paymentIntent.id} (pedido=${orderId})`);
      reportar(new Error(`Cobro exitoso sin pedido: PaymentIntent ${paymentIntent.id}`), {
        paso: 'cobro_sin_pedido',
        clave: orderId,
        negocio: slug,
        pedidoId: orderId,
      });
    } catch (error) {
      this.logger.error(`No se pudo verificar el pedido del PaymentIntent ${paymentIntent.id}: ${mensajeSeguro(error)}`);
    }
  }

  /** Pasos posteriores a marcar el pedido: no tumban el 200, así que Stripe no los reintenta. */
  private fallo(mensaje: string, error: unknown, paymentIntent: Stripe.PaymentIntent, paso: 'webhook_stripe' | 'aviso') {
    this.logger.error(`${mensaje} para PaymentIntent ${paymentIntent.id}: ${mensajeSeguro(error)}`);
    reportar(new Error(`${mensaje}: ${mensajeSeguro(error)}`), {
      paso,
      clave: mensaje,
      negocio: paymentIntent.metadata?.slug,
      pedidoId: paymentIntent.metadata?.orderId,
    });
  }

  private async recalcularCliente(paymentIntent: Stripe.PaymentIntent) {
    try {
      const order = await this.prisma.order.findFirst({
        where: { stripePaymentIntentId: paymentIntent.id },
        select: { clienteId: true },
      });
      if (!order) return;
      await recalcularContadoresCliente(this.prisma, order.clienteId);
    } catch (error) {
      this.fallo('No se pudo recalcular el Cliente', error, paymentIntent, 'webhook_stripe');
    }
  }

  /**
   * PEDIDO_RECIBIDO para TARJETA ahora se dispara aquí — solo cuando el
   * webhook confirma el pago como exitoso, nunca al crear el pedido (ver
   * PublicService.createOrder). Best-effort, mismo principio que
   * encolarPagoConfirmado: nunca debe afectar la respuesta 200 que Stripe
   * espera de este webhook.
   */
  private async encolarPedidoRecibido(paymentIntent: Stripe.PaymentIntent) {
    try {
      const order = await this.prisma.order.findFirst({
        where: { stripePaymentIntentId: paymentIntent.id },
        select: { id: true },
      });
      if (!order) return;

      await this.publicService.notificarPedidoRecibidoTrasPago(order.id);
    } catch (error) {
      this.fallo('No se pudo encolar "pedido recibido"', error, paymentIntent, 'aviso');
    }
  }

  /**
   * "Pago confirmado" (audiencia NEGOCIO) — solo para pedidos TARJETA, es el
   * único metodoPago cuyo estadoPago pasa por este webhook (EFECTIVO/
   * TRANSFERENCIA nacen PAGADO, nunca disparan este evento). Best-effort a
   * propósito (ver NotificacionesQueueService.encolarSeguro): nunca debe
   * afectar la respuesta 200 que Stripe espera de este webhook, ni la
   * actualización de Order/Payment de arriba.
   */
  private async encolarPagoConfirmado(paymentIntent: Stripe.PaymentIntent) {
    try {
      const order = await this.prisma.order.findFirst({
        where: { stripePaymentIntentId: paymentIntent.id },
        select: { tenantId: true, folio: true, total: true },
      });
      if (!order) return;

      void this.notificacionesQueueService.encolarSeguro({
        tenantId: order.tenantId,
        evento: NotificacionEvento.PAGO_CONFIRMADO,
        mensaje: {
          asunto: `Pago confirmado — pedido #${order.folio}`,
          texto: `Se confirmó el pago del pedido #${order.folio} por $${Number(order.total).toFixed(2)}.`,
        },
      });
    } catch (error) {
      this.fallo('No se pudo encolar "pago confirmado"', error, paymentIntent, 'aviso');
    }
  }

  /**
   * order.updateMany above doesn't return the matched row, so tenantId/orderId
   * are resolved here with a separate findFirst. Not folded into the update
   * above on purpose — this insert is allowed to fail independently (see
   * try/catch in the caller) without affecting the Order status update.
   */
  private async createPaymentRecord(paymentIntent: Stripe.PaymentIntent, estadoPago: EstadoPago) {
    const order = await this.prisma.order.findFirst({
      where: { stripePaymentIntentId: paymentIntent.id },
      select: { id: true, tenantId: true },
    });
    if (!order) {
      return;
    }

    await this.prisma.payment.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        stripePaymentIntentId: paymentIntent.id,
        amount: paymentIntent.amount / 100,
        currency: paymentIntent.currency,
        status: estadoPago,
        paymentMethodType: paymentIntent.payment_method_types?.[0] ?? null,
        cardBrand: null,
        last4: null,
        capturedAt: new Date(paymentIntent.created * 1000),
      },
    });
  }

  /** v2 thin events — Connect account capability updates. */
  private async handleThinEvent(notification: Stripe.V2.Core.EventNotification) {
    if (!RELEVANT_THIN_EVENT_TYPES.has(notification.type)) {
      return;
    }

    // v2 notifications are "thin" — related_object only carries id/type/url,
    // never the updated fields themselves. Re-fetching with `include` (same
    // fields TenantService.getStripeStatus reads) is what actually gets
    // us the new capability statuses, not related_object or fetchEvent().
    // Cast needed: EventNotification is a union over every v2 event kind,
    // most of which (e.g. billing meter events) carry no related_object at
    // all — RELEVANT_THIN_EVENT_TYPES already narrowed to the two kinds that do.
    const accountId = (notification as unknown as { related_object?: { id?: string } }).related_object?.id;
    if (!accountId) {
      return;
    }

    const account = await this.stripeService.client.v2.core.accounts.retrieve(accountId, {
      include: ['configuration.merchant', 'configuration.recipient'],
    });
    const chargesEnabled = account.configuration?.merchant?.capabilities?.card_payments?.status === 'active';
    const payoutsEnabled = account.configuration?.recipient?.capabilities?.stripe_balance?.payouts?.status === 'active';

    // updateMany (not update): matches 0 rows and does nothing — no
    // throw — when this account.id isn't any tenant's, e.g. an unrelated
    // Stripe account. Same "ignore, respond 200" outcome either way.
    await this.prisma.tenant.updateMany({
      where: { stripeAccountId: accountId },
      data: { stripeChargesEnabled: chargesEnabled, stripePayoutsEnabled: payoutsEnabled },
    });
  }
}
