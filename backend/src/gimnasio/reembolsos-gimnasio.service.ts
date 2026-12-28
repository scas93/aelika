import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type Stripe from 'stripe';
import type { IntentoPagoPaqueteModel } from '../../generated/prisma/models/IntentoPagoPaquete';
import { Role } from '../../generated/prisma/enums';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { CorreoCuentaService } from '../correos/correo-cuenta.service';
import { mensajeSeguro } from '../monitoreo/limpiar';
import { reportar } from '../monitoreo/monitoreo';
import { PrismaService } from '../prisma/prisma.service';
import { acotarATenant } from '../prisma/tenant-prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { cerrarCompraEnTx } from './compras-cierre';
import { yaSalioElDinero, type CobroEnLinea } from './pagos-panel';
import { bloquearSocio } from './recepcion-vista';
import { conflicto } from './solicitudes';

/** Mientras una petición está hablando con Stripe, otra no vuelve a intentarlo. */
const SEGUNDOS_EN_CURSO = 60;

export const MSG_REEMBOLSO_EN_CURSO =
  'Este pago ya se está reembolsando. Espera un momento y vuelve a revisar.';
export const MSG_SIN_CONFIRMAR =
  'Stripe todavía no confirma el reembolso. El paquete no ha cambiado; lo revisaremos solos y aquí verás cuando quede.';
export const MSG_NO_REEMBOLSABLE = 'Este pago no se puede reembolsar.';
export const MSG_EN_DISPUTA =
  'Este pago está en disputa: no se puede reembolsar hasta que la disputa se cierre.';
const rechazo = (detalle: string) =>
  `Stripe rechazó el reembolso y el paquete no cambió. ${detalle}`;

export type ResultadoReembolso = {
  estado: 'REEMBOLSADO' | 'ANULADO' | 'EN_CURSO';
  mensaje: string;
};

export const aCobro = (i: IntentoPagoPaqueteModel): CobroEnLinea => ({
  estado: i.estado,
  precio: Number(i.precio),
  reembolsoSolicitadoAt: i.reembolsoSolicitadoAt,
  reembolsoExternoAt: i.reembolsoExternoAt,
  reembolsoExternoMonto:
    i.reembolsoExternoMonto === null ? null : Number(i.reembolsoExternoMonto),
  disputaEstado: i.disputaEstado,
});

const idDe = (x: string | { id: string } | null | undefined) =>
  typeof x === 'string' ? x : (x?.id ?? null);

/**
 * Reembolsos pedidos desde el panel, reembolsos hechos en Stripe y disputas de los cobros con tarjeta del gimnasio. El paquete solo
 * cambia cuando Stripe confirma que el dinero se devolvió (o cuando ya había salido por otro lado y alguien pide anularlo). Todo es
 * idempotente: dos personas a la vez producen un solo reembolso y un evento repetido no cambia nada.
 */
import { devolverComision } from './pagos-gimnasio';

@Injectable()
export class ReembolsosGimnasioService {
  private readonly logger = new Logger(ReembolsosGimnasioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly correo: CorreoCuentaService,
  ) {}

  // ───────────────────────── Desde el panel ─────────────────────────

  async reembolsar(
    user: JwtPayload,
    intentoId: string,
    motivo: string,
  ): Promise<ResultadoReembolso> {
    const db = acotarATenant(this.prisma, user.tenantId);
    const visto = await db.intentoPagoPaquete.findFirst({
      where: { id: intentoId },
    });
    if (!visto) throw new NotFoundException('Pago no encontrado');

    const paso = await db.$transaction(async (tx) => {
      await bloquearSocio(tx, user.tenantId, visto.socioId);
      const i = await tx.intentoPagoPaquete.findFirstOrThrow({
        where: { id: intentoId },
      });
      if (i.estado === 'REEMBOLSADO') return 'YA' as const;
      if (i.estado !== 'PAGADO' || !i.compraId)
        throw conflicto('NO_REEMBOLSABLE', MSG_NO_REEMBOLSABLE);
      if (i.disputaEstado === 'ABIERTA')
        throw conflicto('EN_DISPUTA', MSG_EN_DISPUTA);
      const compra = await tx.compraPaquete.findFirstOrThrow({
        where: { id: i.compraId },
      });
      const ahora = new Date();
      if (yaSalioElDinero(aCobro(i))) {
        if (compra.estado !== 'CONFIRMADA') return 'YA_ANULADO' as const;
        await cerrarCompraEnTx(tx, user, compra, 'ANULADA', motivo, ahora);
        await tx.intentoPagoPaquete.update({
          where: { id: i.id },
          data: {
            reembolsoSolicitadoPorId: user.sub,
            reembolsoMotivo: motivo,
            // Lo devuelto fuera queda como reembolsado; una disputa perdida sigue diciendo que se perdió.
            ...(i.disputaEstado === 'PERDIDA'
              ? {}
              : {
                  estado: 'REEMBOLSADO' as const,
                  reembolsadoAt: i.reembolsoExternoAt,
                  mensajeReembolso: `Ese paquete ya no está activo. Motivo: ${motivo}`,
                }),
          },
        });
        return 'ANULADO' as const;
      }
      if (compra.estado !== 'CONFIRMADA')
        throw conflicto('NO_REEMBOLSABLE', MSG_NO_REEMBOLSABLE);
      if (i.reembolsoSolicitadoAt) {
        // Otra petición reciente está en ello. Si ya pasó un rato, esta revisa en qué quedó.
        if (
          ahora.getTime() - i.reembolsoSolicitadoAt.getTime() <
          SEGUNDOS_EN_CURSO * 1000
        )
          throw conflicto('REEMBOLSO_EN_CURSO', MSG_REEMBOLSO_EN_CURSO);
        return 'PEDIR' as const;
      }
      await tx.intentoPagoPaquete.update({
        where: { id: i.id },
        data: {
          reembolsoSolicitadoAt: ahora,
          reembolsoSolicitadoPorId: user.sub,
          reembolsoMotivo: motivo,
          reembolsoError: null,
        },
      });
      return 'PEDIR' as const;
    });

    if (paso === 'YA')
      return {
        estado: 'REEMBOLSADO',
        mensaje: 'Este pago ya estaba reembolsado.',
      };
    if (paso === 'ANULADO' || paso === 'YA_ANULADO')
      return { estado: 'ANULADO', mensaje: 'El paquete quedó anulado.' };
    return this.pedirAStripe(intentoId);
  }

  /**
   * Le pide el reembolso a Stripe (o pregunta en qué quedó) y aplica el resultado. Lanza 409 si Stripe lo rechaza: en ese caso se
   * suelta la marca para que se pueda volver a intentar. Si no se sabe qué pasó, la marca se queda y el paquete no cambia.
   */
  private async pedirAStripe(intentoId: string): Promise<ResultadoReembolso> {
    const i = await this.prisma.intentoPagoPaquete.findFirst({
      where: { id: intentoId },
    });
    if (i?.estado === 'REEMBOLSADO')
      return { estado: 'REEMBOLSADO', mensaje: 'Reembolso hecho.' };
    // La marca se soltó entre tanto (Stripe lo rechazó en otra petición).
    if (!i?.reembolsoSolicitadoAt || !i.stripePaymentIntentId)
      throw conflicto('NO_REEMBOLSABLE', MSG_NO_REEMBOLSABLE);

    let refund: Stripe.Refund | null = null;
    try {
      refund = i.stripeRefundId
        ? await this.stripe.client.refunds.retrieve(i.stripeRefundId)
        : await this.stripe.client.refunds.create(
            {
              payment_intent: i.stripePaymentIntentId,
              // A la cuenta del gimnasio se le revierte la transferencia: el dinero sale de ahí.
              reverse_transfer: true,
              ...(await devolverComision(
                this.stripe.client,
                i.stripePaymentIntentId,
              )),
              metadata: { intentoId: i.id, origen: 'PANEL' },
            },
            {
              idempotencyKey: `gim-reembolso-panel-${i.id}-${i.reembolsoVersion}`,
            },
          );
    } catch (err) {
      const e = err as { code?: string; type?: string; message?: string };
      if (e.code !== 'charge_already_refunded') {
        const definitivo =
          e.type === 'StripeInvalidRequestError' ||
          e.type === 'StripeCardError';
        this.logger.warn(
          `Reembolso del intento ${i.id} ${definitivo ? 'rechazado' : 'sin confirmar'}: ${mensajeSeguro(err)}`,
        );
        if (!definitivo) {
          await this.prisma.intentoPagoPaquete.updateMany({
            where: { id: i.id, estado: 'PAGADO' },
            data: { reembolsoError: MSG_SIN_CONFIRMAR },
          });
          return { estado: 'EN_CURSO', mensaje: MSG_SIN_CONFIRMAR };
        }
        await this.soltar(i, mensajeSeguro(err));
        throw conflicto('REEMBOLSO_RECHAZADO', rechazo(mensajeSeguro(err)));
      }
    }

    if (
      refund &&
      (refund.status === 'failed' || refund.status === 'canceled')
    ) {
      const detalle = refund.failure_reason ?? refund.status;
      await this.soltar(i, detalle);
      throw conflicto('REEMBOLSO_RECHAZADO', rechazo(detalle));
    }
    if (refund && refund.status !== 'succeeded') {
      await this.prisma.intentoPagoPaquete.updateMany({
        where: { id: i.id, estado: 'PAGADO' },
        data: { stripeRefundId: refund.id, reembolsoError: MSG_SIN_CONFIRMAR },
      });
      return { estado: 'EN_CURSO', mensaje: MSG_SIN_CONFIRMAR };
    }
    await this.aplicar(i, refund?.id ?? null);
    return {
      estado: 'REEMBOLSADO',
      mensaje: 'Reembolso hecho y paquete anulado.',
    };
  }

  private async soltar(i: IntentoPagoPaqueteModel, error: string) {
    await this.prisma.intentoPagoPaquete.updateMany({
      where: { id: i.id, estado: 'PAGADO' },
      data: {
        reembolsoSolicitadoAt: null,
        reembolsoSolicitadoPorId: null,
        reembolsoMotivo: null,
        stripeRefundId: null,
        reembolsoVersion: { increment: 1 },
        reembolsoError: error.slice(0, 300),
      },
    });
  }

  /** El dinero ya se devolvió: anula el paquete (mismo camino que «Anular») y cierra el pago, una sola vez. */
  private async aplicar(i: IntentoPagoPaqueteModel, refundId: string | null) {
    const db = acotarATenant(this.prisma, i.tenantId);
    await db.$transaction(async (tx) => {
      await bloquearSocio(tx, i.tenantId, i.socioId);
      const actual = await tx.intentoPagoPaquete.findFirstOrThrow({
        where: { id: i.id },
      });
      if (actual.estado !== 'PAGADO' || !actual.compraId) return;
      const ahora = new Date();
      const motivo = actual.reembolsoMotivo ?? 'Reembolso con tarjeta';
      const compra = await tx.compraPaquete.findFirstOrThrow({
        where: { id: actual.compraId },
      });
      if (compra.estado === 'CONFIRMADA')
        await cerrarCompraEnTx(
          tx,
          {
            tenantId: i.tenantId,
            sub: actual.reembolsoSolicitadoPorId ?? actual.socioId,
          },
          compra,
          'ANULADA',
          motivo,
          ahora,
        );
      await tx.intentoPagoPaquete.update({
        where: { id: actual.id },
        data: {
          estado: 'REEMBOLSADO',
          stripeRefundId: refundId ?? actual.stripeRefundId,
          reembolsadoAt: ahora,
          reembolsoError: null,
          mensajeReembolso: `Ese paquete ya no está activo. Motivo: ${motivo}`,
        },
      });
    });
  }

  /** Los pedidos que se quedaron sin confirmar: los revisa el mismo ciclo que caduca los intentos. */
  async resolverPendientes(ahora = new Date()) {
    const filas = await this.prisma.intentoPagoPaquete.findMany({
      where: {
        estado: 'PAGADO',
        reembolsoSolicitadoAt: {
          lte: new Date(ahora.getTime() - SEGUNDOS_EN_CURSO * 1000),
        },
      },
      orderBy: { reembolsoSolicitadoAt: 'asc' },
      take: 50,
    });
    let resueltos = 0;
    for (const f of filas) {
      try {
        if ((await this.pedirAStripe(f.id)).estado === 'REEMBOLSADO')
          resueltos++;
      } catch (error) {
        this.logger.warn(
          `No se pudo resolver el reembolso del intento ${f.id}: ${mensajeSeguro(error)}`,
        );
      }
    }
    return { resueltos };
  }

  // ───────────────────────── Eventos de Stripe ─────────────────────────

  /**
   * `charge.refunded` y `charge.dispute.*`. Se reconoce por el PaymentIntent: si no es de un intento del gimnasio no se hace nada
   * (los cobros de menudeo siguen exactamente como antes).
   */
  async procesarEventoDeCargo(tipo: string, objeto: unknown) {
    const o = objeto as {
      id: string;
      payment_intent?: string | { id: string } | null;
    };
    const piId = idDe(o.payment_intent);
    if (!piId) return;
    const intento = await this.prisma.intentoPagoPaquete.findUnique({
      where: { stripePaymentIntentId: piId },
    });
    if (!intento) return;
    if (tipo === 'charge.refunded')
      return this.reembolsoVisto(intento, objeto as Stripe.Charge);
    return this.disputa(tipo, intento, objeto as Stripe.Dispute);
  }

  private async reembolsoVisto(
    intento: IntentoPagoPaqueteModel,
    cargo: Stripe.Charge,
  ) {
    // Ya cerrado, o es el reembolso automático en marcha: es nuestro.
    if (
      intento.estado === 'REEMBOLSADO' ||
      intento.estado === 'REEMBOLSO_PENDIENTE'
    )
      return;
    if (intento.reembolsoSolicitadoAt) {
      // Lo pidió el panel: se confirma por aquí si la petición no alcanzó a hacerlo. Un rechazo ya quedó guardado.
      await this.pedirAStripe(intento.id).catch((error) =>
        this.logger.warn(
          `Reembolso del intento ${intento.id} sin aplicar: ${mensajeSeguro(error)}`,
        ),
      );
      return;
    }
    await this.prisma.intentoPagoPaquete.updateMany({
      where: { id: intento.id },
      data: {
        reembolsoExternoAt: intento.reembolsoExternoAt ?? new Date(),
        reembolsoExternoMonto: (cargo.amount_refunded ?? 0) / 100,
      },
    });
    this.logger.log(`Reembolso hecho fuera de Aelika, intento=${intento.id}`);
  }

  private async disputa(
    tipo: string,
    intento: IntentoPagoPaqueteModel,
    d: Stripe.Dispute,
  ) {
    const ahora = new Date();
    const comun = {
      stripeDisputeId: d.id,
      disputaMotivo: d.reason ?? null,
    };
    if (tipo === 'charge.dispute.created') {
      // Solo abre si no había nada: un «creada» que llega tarde no reabre una cerrada, ni avisa dos veces.
      const { count } = await this.prisma.intentoPagoPaquete.updateMany({
        where: { id: intento.id, disputaEstado: null },
        data: { ...comun, disputaEstado: 'ABIERTA', disputaAbiertaAt: ahora },
      });
      if (count === 1) await this.avisarDisputa(intento);
      return;
    }
    if (tipo === 'charge.dispute.closed') {
      await this.prisma.intentoPagoPaquete.updateMany({
        where: { id: intento.id },
        data: {
          ...comun,
          // `won` y `warning_closed` (consulta cerrada sin cargo) dejan el dinero donde estaba.
          disputaEstado: d.status === 'lost' ? 'PERDIDA' : 'GANADA',
          disputaAbiertaAt: intento.disputaAbiertaAt ?? ahora,
          disputaCerradaAt: ahora,
        },
      });
    }
  }

  /** Correo a Gerente y Dueño. Nunca lanza: la disputa ya quedó guardada y se ve en «Hoy» y en Pagos. */
  private async avisarDisputa(intento: IntentoPagoPaqueteModel) {
    try {
      const [socio, usuarios] = await Promise.all([
        this.prisma.socioGimnasio.findFirst({
          where: { id: intento.socioId, tenantId: intento.tenantId },
          select: { nombre: true },
        }),
        this.prisma.user.findMany({
          where: {
            tenantId: intento.tenantId,
            activo: true,
            rol: { in: [Role.GERENTE, Role.DUENO] },
          },
          select: { email: true },
        }),
      ]);
      for (const u of usuarios)
        await this.correo.enviar(u.email, {
          asunto: 'Un pago con tarjeta está en disputa',
          titulo: 'Pago en disputa',
          parrafos: [
            `El banco de ${socio?.nombre ?? 'un socio'} abrió una disputa por «${intento.nombrePaquete}» ($${intento.precio.toFixed(2)} MXN).`,
            'El paquete sigue como estaba: no anulamos nada automáticamente.',
            'Revísalo en «Pagos» dentro del panel.',
          ],
        });
    } catch (err) {
      reportar(err, {
        paso: 'aviso',
        clave: 'disputa de gimnasio',
        negocio: intento.tenantId,
      });
      this.logger.warn(
        `No se pudo avisar de la disputa ${intento.id}: ${mensajeSeguro(err)}`,
      );
    }
  }

  /** Disputas abiertas, para la tarjeta de «Hoy». */
  async disputasAbiertas(tenantId: string) {
    const filas = await acotarATenant(
      this.prisma,
      tenantId,
    ).intentoPagoPaquete.findMany({
      where: { disputaEstado: 'ABIERTA' },
      include: { socio: { select: { nombre: true } } },
      orderBy: [{ disputaAbiertaAt: 'desc' }, { id: 'desc' }],
      take: 20,
    });
    return filas.map((f) => ({
      id: f.id,
      socio: f.socio.nombre,
      paquete: f.nombrePaquete,
      precio: f.precio.toFixed(2),
    }));
  }
}
