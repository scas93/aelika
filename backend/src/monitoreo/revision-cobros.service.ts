import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { EstadoPago, TipoOrden } from '../../generated/prisma/client';
import { reportar } from './monitoreo';
import {
  buscarNegocioDeCobro,
  esCobroAjeno,
  type NegocioDeCobro,
} from './cobro-ajeno';
import { METADATO_TIPO, TIPO_COBRO_GIMNASIO } from '../gimnasio/pagos-gimnasio';
import {
  TIPOS_COMERCIO,
  admiteTipo,
  reportarTipoNoSoportado,
} from '../common/tipo-negocio';

/** Cuánto hacia atrás se revisa (por fecha de creación del PaymentIntent). */
export const VENTANA_REVISION_MS = 72 * 60 * 60 * 1000;
/** Margen para que el webhook llegue antes de dar el cobro por no confirmado. */
export const GRACIA_WEBHOOK_MS = 5 * 60 * 1000;
/** Un mismo cobro sin confirmar se vuelve a reportar cada hora (con holgura sobre la revisión de cada 10 min). */
const RECORDATORIO_MS = 55 * 60 * 1000;

/**
 * Compara contra Stripe: cobros exitosos de la tienda cuyo pedido no quedó PAGADO (el webhook no llegó o falló).
 * SOLO LECTURA: reporta, nunca corrige datos. Ver docs/monitoreo.md.
 *
 * Recorre los cobros de Stripe, no los negocios. Para cada cobro intenta resolver su negocio con la metadata (`tenantId` o, si no,
 * `slug`): si se resuelve y es de un tipo desconocido, el cobro se omite (no cuenta como revisado ni como discrepancia; solo queda
 * un reporte de tipo no soportado). Un cobro sin resolver de modo prueba cuyo negocio no existe en esta base es ajeno (otro
 * ambiente con la misma cuenta de Stripe): solo queda en el log. En modo real, o si el negocio no se puede resolver (sin metadata o
 * la base no responde), se reporta.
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
    // Un negocio se consulta una sola vez por corrida.
    const negocios = new Map<string, Promise<NegocioDeCobro>>();
    const cobros = this.stripeService.client.paymentIntents.list({
      created: { gte: Math.floor((ahora.getTime() - VENTANA_REVISION_MS) / 1000) },
      expand: ['data.latest_charge'],
      limit: 100,
    });

    for await (const pi of cobros) {
      const { orderId, slug } = pi.metadata ?? {};
      // Un cobro de un paquete de gimnasio se revisa contra su intento de pago, no contra un pedido (no hay Order).
      if (pi.metadata?.[METADATO_TIPO] === TIPO_COBRO_GIMNASIO) {
        if (pi.status !== 'succeeded') continue;
        const cargoGim = typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
        if (ahora.getTime() - (cargoGim?.created ?? pi.created) * 1000 < GRACIA_WEBHOOK_MS) continue;
        revisados++;
        const intento = await this.prisma.intentoPagoPaquete.findFirst({
          where: pi.metadata.intentoId
            ? { OR: [{ stripePaymentIntentId: pi.id }, { id: pi.metadata.intentoId }] }
            : { stripePaymentIntentId: pi.id },
          select: { id: true, estado: true },
        });
        // Pagado (compra creada) o reembolsado: todo en orden. Cualquier otra cosa es un cobro sin resolver.
        if (intento && (intento.estado === 'PAGADO' || intento.estado === 'REEMBOLSADO')) continue;
        if (
          esCobroAjeno(pi, await this.resolverNegocio(pi.metadata, negocios))
        ) {
          this.registrarAjeno(pi.id);
          continue;
        }
        sinConfirmar++;
        const situacionGim = intento ? `el intento sigue en ${intento.estado}` : 'no existe el intento';
        this.logger.error(`Cobro de gimnasio sin resolver: PaymentIntent ${pi.id}, ${situacionGim}`);
        reportar(new Error(`Cobro de gimnasio sin resolver: ${situacionGim} (PaymentIntent ${pi.id})`), {
          paso: 'cobro_sin_pedido',
          clave: pi.id,
          negocio: slug,
          cadaMs: RECORDATORIO_MS,
        });
        continue;
      }
      // Sin orderId no es un cobro de la tienda.
      if (pi.status !== 'succeeded' || !orderId) continue;
      const negocio = await this.resolverNegocio(pi.metadata, negocios);
      // Un pedido de un negocio de otro tipo no es de la tienda: si aparece, se reporta.
      if (negocio && !admiteTipo(negocio.tipoStorefront, TIPOS_COMERCIO)) {
        reportarTipoNoSoportado(
          'revisión de cobros',
          negocio.slug,
          negocio.tipoStorefront,
        );
        continue;
      }
      const cargo = typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
      const cobradoMs = (cargo?.created ?? pi.created) * 1000;
      if (ahora.getTime() - cobradoMs < GRACIA_WEBHOOK_MS) continue;
      revisados++;

      const pedido = await this.prisma.order.findFirst({
        where: { stripePaymentIntentId: pi.id, tipo: TipoOrden.B2C },
        select: { id: true, estadoPago: true },
      });
      if (pedido && (pedido.estadoPago === EstadoPago.PAGADO || pedido.estadoPago === EstadoPago.REEMBOLSADO)) continue;
      if (esCobroAjeno(pi, negocio)) {
        this.registrarAjeno(pi.id);
        continue;
      }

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
  private registrarAjeno(piId: string) {
    this.logger.log(
      `Cobro de prueba ajeno (su negocio no existe aquí): PaymentIntent ${piId}, no se reporta`,
    );
  }

  /** El negocio dueño del cobro, consultado una vez por corrida (ver `buscarNegocioDeCobro`). */
  private resolverNegocio(
    metadata: Record<string, string> | null | undefined,
    cache: Map<string, Promise<NegocioDeCobro>>,
  ): Promise<NegocioDeCobro> {
    const { tenantId, slug } = metadata ?? {};
    const llave = tenantId ? `id:${tenantId}` : `slug:${slug ?? ''}`;
    let busqueda = cache.get(llave);
    if (!busqueda) {
      busqueda = buscarNegocioDeCobro(this.prisma, metadata, (detalle) =>
        this.logger.warn(
          `Revisión de cobros: no se pudo resolver el negocio de un cobro (${detalle})`,
        ),
      );
      cache.set(llave, busqueda);
    }
    return busqueda;
  }
}
