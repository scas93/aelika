import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type Stripe from 'stripe';
import type { Tenant } from '../../generated/prisma/client';
import type { IntentoPagoPaqueteModel } from '../../generated/prisma/models/IntentoPagoPaquete';
import { Role } from '../../generated/prisma/enums';
import { stripeConectado } from '../common/metodos-pago';
import { fechaEnMexico, sumarDiasFecha } from '../common/horario';
import { CorreoCuentaService } from '../correos/correo-cuenta.service';
import { mensajeSeguro } from '../monitoreo/limpiar';
import { reportar } from '../monitoreo/monitoreo';
import { buscarNegocioDeCobro, esCobroAjeno } from '../monitoreo/cobro-ajeno';
import { PrismaService } from '../prisma/prisma.service';
import { acotarATenant } from '../prisma/tenant-prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { aDate } from './series';
import { aBase, alDia, bloquearSocio } from './recepcion-vista';
import { finEfectivo, resolverCompras, type Decision } from './compras';
import { conflicto, pendienteViva } from './solicitudes';
import {
  HORAS_INTENTO,
  METADATO_TIPO,
  MINIMO_TARJETA,
  MENSAJE_POR_MOTIVO,
  MSG_INTENTO_CADUCADO,
  MSG_TARJETA_NO_DISPONIBLE,
  TIPO_COBRO_GIMNASIO,
  codigoDeConflicto,
  esPruebaElegible,
  revisarCompraConTarjeta,
  type MotivoReembolso,
  type TxCliente,
  comisionRetenida,
  devolverComision,
} from './pagos-gimnasio';
import type { SesionDeSocio } from './tienda/acceso-socio.service';

const MSG_PAGO_NO_INICIADO =
  'No pudimos iniciar el pago con tarjeta, intenta de nuevo.';
const MSG_PAQUETE_SIN_TARJETA =
  'Ese paquete ya no está disponible con tarjeta. Elige otro.';

/** Lo que el panel muestra de un reembolso automático. */
export interface ReembolsoAutomatico {
  id: string;
  socio: string;
  paquete: string;
  precio: string;
  motivo: string;
  mensaje: string;
  fecha: string;
  reembolsado: boolean;
}

/** ¿El PaymentIntent es de un paquete de gimnasio? Lo dicen sus metadatos, no el tipo del negocio ni el pedido. */
export const esCobroDeGimnasio = (
  pi: Pick<Stripe.PaymentIntent, 'metadata'> | undefined,
) => pi?.metadata?.[METADATO_TIPO] === TIPO_COBRO_GIMNASIO;

/**
 * Cobro con tarjeta de los paquetes del gimnasio. El socio crea un INTENTO (no una compra); la compra nace solo cuando Stripe
 * confirma el pago, en una transacción bajo el candado del socio (el mismo de recepción y de las reservas). Si el paquete ya no se
 * puede activar se reembolsa solo. Todo es idempotente: el doble clic reutiliza el intento y un webhook repetido no vuelve a
 * comprar ni reactiva un paquete reembolsado.
 */
@Injectable()
export class PagosGimnasioService {
  private readonly logger = new Logger(PagosGimnasioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly correo: CorreoCuentaService,
  ) {}

  private db(tenantId: string) {
    return acotarATenant(this.prisma, tenantId);
  }

  /** «Conectado»: la misma definición que el resto de la plataforma (cuenta + cobros habilitados). */
  tarjetaDisponible(
    t: Pick<Tenant, 'stripeAccountId' | 'stripeChargesEnabled'>,
  ) {
    return stripeConectado(t) && this.stripe.configurado !== false;
  }

  // ───────────────────────── Lo que ve el socio antes de pagar ─────────────────────────

  /**
   * «Tu compra»: qué pasaría con este paquete (se activa hoy o queda en cola, y desde cuándo) y con qué métodos se paga. No
   * escribe. Lanza 409 con el motivo si hoy no se podría comprar (cola llena, límite, prueba ya usada).
   */
  async vistaDeCompra(s: SesionDeSocio, paqueteId: string) {
    const ahora = new Date();
    const conectado = this.tarjetaDisponible(s.tenant);
    const paquete = await this.db(s.tenant.id).paquete.findFirst({
      where: { id: paqueteId, visible: true },
    });
    if (!paquete)
      throw new NotFoundException(
        'Ese paquete ya no está disponible. Elige otro.',
      );
    const tarjeta = paquete.aceptaTarjeta && conectado;
    if (!tarjeta && !paquete.aceptaEfectivo)
      throw conflicto('TARJETA_NO_DISPONIBLE', MSG_TARJETA_NO_DISPONIBLE);
    if (paquete.esPrueba && !tarjeta)
      throw conflicto('TARJETA_NO_DISPONIBLE', MSG_TARJETA_NO_DISPONIBLE);

    const { socio, filas } = await this.db(s.tenant.id).$transaction(
      async (tx) => {
        await bloquearSocio(tx, s.tenant.id, s.socio.id);
        const socio = await tx.socioGimnasio.findFirstOrThrow({
          where: { id: s.socio.id },
        });
        return { socio, filas: await alDia(tx, s.socio.id, ahora) };
      },
    );
    const decision = revisarCompraConTarjeta(
      filas,
      paquete,
      socio.telefonoVerificadoAt,
      ahora,
    );
    return {
      paquete: {
        id: paquete.id,
        nombre: paquete.nombre,
        clases: paquete.clases,
        precio: paquete.precio.toFixed(2),
        vigenciaDias: paquete.vigenciaDias,
        esPrueba: paquete.esPrueba,
      },
      metodos: {
        tarjeta,
        efectivo: paquete.aceptaEfectivo && !paquete.esPrueba,
      },
      tarjetaNoDisponible: paquete.aceptaTarjeta && !conectado,
      ...this.cuandoEmpieza(filas, decision, ahora),
    };
  }

  /** «Hoy, al pagar» o «En cola · empieza el …» (como máximo: puede empezar antes si el activo se agota). */
  private cuandoEmpieza(
    filas: Parameters<typeof aBase>[0][],
    decision: Exclude<Decision, { tipo: 'RECHAZAR' }>,
    ahora: Date,
  ) {
    if (decision.tipo === 'ACTIVAR')
      return { enCola: false, empiezaEl: decision.inicioDia };
    const res = resolverCompras(filas.map(aBase), ahora);
    const fin = res.vigentes
      .map((v) => finEfectivo(v))
      .sort()
      .at(-1);
    return { enCola: true, empiezaEl: fin ? sumarDiasFecha(fin, 1) : null };
  }

  // ───────────────────────── Crear el intento ─────────────────────────

  /**
   * Crea (o reutiliza, con la misma `llave`) el intento de pago y su PaymentIntent. Valida todo antes de cobrar: tarjeta
   * disponible, paquete con tarjeta, precio que vio, cola, límite y elegibilidad de la prueba. Un solo intento abierto por socio:
   * abrir otro cancela el anterior (así dos pestañas no pueden pagar la prueba a la vez).
   */
  async iniciar(
    s: SesionDeSocio,
    dto: { paqueteId: string; precio: string; llave: string },
  ) {
    if (!this.tarjetaDisponible(s.tenant))
      throw conflicto('TARJETA_NO_DISPONIBLE', MSG_TARJETA_NO_DISPONIBLE);
    const tenantId = s.tenant.id;
    const socioId = s.socio.id;
    const ahora = new Date();

    const { intento, anterior } = await this.db(tenantId).$transaction(
      async (tx) => {
        await bloquearSocio(tx, tenantId, socioId);
        const reintento = await tx.intentoPagoPaquete.findFirst({
          where: { llave: dto.llave, socioId },
        });
        if (reintento) return { intento: reintento, anterior: null };

        const paquete = await tx.paquete.findFirst({
          where: { id: dto.paqueteId, visible: true, aceptaTarjeta: true },
        });
        if (!paquete) throw new NotFoundException(MSG_PAQUETE_SIN_TARJETA);
        if (paquete.precio.toFixed(2) !== dto.precio)
          throw conflicto(
            'PRECIO_CAMBIO',
            `El precio de «${paquete.nombre}» cambió. Revísalo y vuelve a intentarlo.`,
          );
        if (Number(paquete.precio) < MINIMO_TARJETA)
          throw conflicto('TARJETA_NO_DISPONIBLE', MSG_TARJETA_NO_DISPONIBLE);

        const socio = await tx.socioGimnasio.findFirstOrThrow({
          where: { id: socioId },
        });
        const filas = await alDia(tx, socioId, ahora);
        revisarCompraConTarjeta(
          filas,
          paquete,
          socio.telefonoVerificadoAt,
          ahora,
        );

        // Un solo intento abierto: el anterior se cancela (y su PaymentIntent, fuera de la transacción).
        const abierto = await tx.intentoPagoPaquete.findFirst({
          where: { pendienteDe: socioId },
        });
        if (abierto)
          await tx.intentoPagoPaquete.update({
            where: { id: abierto.id },
            data: {
              estado: 'CANCELADO',
              pendienteDe: null,
              canceladoAt: ahora,
            },
          });
        const creado = await tx.intentoPagoPaquete.create({
          data: {
            tenantId,
            socioId,
            paqueteId: paquete.id,
            llave: dto.llave,
            nombrePaquete: paquete.nombre,
            precio: paquete.precio,
            clases: paquete.clases,
            vigenciaDias: paquete.vigenciaDias,
            esPrueba: paquete.esPrueba,
            pendienteDe: socioId,
            caducaAt: new Date(ahora.getTime() + HORAS_INTENTO * 3_600_000),
          },
        });
        return { intento: creado, anterior: abierto };
      },
    );

    if (anterior?.stripePaymentIntentId)
      await this.cancelarCobro(anterior.stripePaymentIntentId);

    // Reintento de un intento que ya no está abierto: la pantalla muestra su resultado, no un formulario.
    if (intento.estado !== 'PENDIENTE')
      return this.respuestaInicial(intento, null);
    if (intento.caducaAt <= ahora)
      throw conflicto('INTENTO_CADUCADO', MSG_INTENTO_CADUCADO);

    const pi = await this.cobroDe(s.tenant, intento);
    return this.respuestaInicial(intento, pi.client_secret ?? null);
  }

  private respuestaInicial(
    intento: IntentoPagoPaqueteModel,
    clientSecret: string | null,
  ) {
    return {
      id: intento.id,
      estado: intento.estado,
      clientSecret,
      paquete: intento.nombrePaquete,
      total: intento.precio.toFixed(2),
      esPrueba: intento.esPrueba,
    };
  }

  /** Crea el PaymentIntent del intento (llave de idempotencia fija: dos peticiones a la vez obtienen el mismo) o lo recupera. */
  private async cobroDe(t: Tenant, intento: IntentoPagoPaqueteModel) {
    try {
      if (intento.stripePaymentIntentId)
        return await this.stripe.client.paymentIntents.retrieve(
          intento.stripePaymentIntentId,
        );
      const centavos = Math.round(Number(intento.precio) * 100);
      const comision = comisionRetenida(t.slug, centavos);
      const pi = await this.stripe.client.paymentIntents.create(
        {
          amount: centavos,
          currency: 'mxn',
          // Cobro único con tarjeta, a la cuenta del gimnasio. Solo se retiene algo si su precio ya incluye la comisión de Stripe.
          ...(comision ? { application_fee_amount: comision } : {}),
          payment_method_types: ['card'],
          transfer_data: { destination: t.stripeAccountId! },
          metadata: {
            [METADATO_TIPO]: TIPO_COBRO_GIMNASIO,
            intentoId: intento.id,
            tenantId: t.id,
            slug: t.slug,
          },
        },
        { idempotencyKey: `gim-pi-${intento.id}` },
      );
      await this.prisma.intentoPagoPaquete.updateMany({
        where: { id: intento.id, stripePaymentIntentId: null },
        data: { stripePaymentIntentId: pi.id },
      });
      return pi;
    } catch (err) {
      this.logger.error(
        `No se pudo iniciar el cobro del intento ${intento.id}: ${mensajeSeguro(err)}`,
      );
      reportar(err, {
        paso: 'iniciar_pago',
        clave: 'crear PaymentIntent de gimnasio',
        negocio: t.slug,
      });
      // Sin cobro no hay intento abierto: se libera el lugar del socio.
      await this.prisma.intentoPagoPaquete
        .updateMany({
          where: {
            id: intento.id,
            estado: 'PENDIENTE',
            stripePaymentIntentId: null,
          },
          data: {
            estado: 'CANCELADO',
            pendienteDe: null,
            canceladoAt: new Date(),
          },
        })
        .catch(() => undefined);
      throw new ServiceUnavailableException(MSG_PAGO_NO_INICIADO);
    }
  }

  /** Cancela un cobro sin pagar en Stripe. Si ya se pagó (o está en proceso) no se toca: el webhook decide. */
  private async cancelarCobro(piId: string): Promise<boolean> {
    try {
      await this.stripe.client.paymentIntents.cancel(piId);
      return true;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'resource_missing') return true;
      if (code !== 'payment_intent_unexpected_state')
        this.logger.warn(
          `No se pudo cancelar el cobro ${piId}: ${mensajeSeguro(err)}`,
        );
      return false;
    }
  }

  // ───────────────────────── Lo que ve el socio después de pagar ─────────────────────────

  /**
   * El resultado de un intento (es el socio de la sesión, nunca otro: 404). Mientras está pendiente se le pregunta a Stripe, así
   * un pago ya hecho se confirma aunque el webhook tarde o se haya perdido (es la misma operación idempotente del webhook).
   */
  async estado(s: SesionDeSocio, id: string) {
    let intento = await this.db(s.tenant.id).intentoPagoPaquete.findFirst({
      where: { id, socioId: s.socio.id },
    });
    if (!intento) throw new NotFoundException('Pago no encontrado');
    if (intento.estado === 'PENDIENTE' && intento.stripePaymentIntentId) {
      try {
        const pi = await this.stripe.client.paymentIntents.retrieve(
          intento.stripePaymentIntentId,
        );
        if (pi.status === 'succeeded') {
          await this.confirmarPago(intento.id, pi);
          intento = await this.db(
            s.tenant.id,
          ).intentoPagoPaquete.findFirstOrThrow({ where: { id } });
        }
      } catch (err) {
        this.logger.warn(
          `No se pudo consultar el cobro del intento ${id}: ${mensajeSeguro(err)}`,
        );
      }
    }
    return this.vistaDeResultado(s, intento);
  }

  private async vistaDeResultado(
    s: SesionDeSocio,
    intento: IntentoPagoPaqueteModel,
  ) {
    const base = {
      id: intento.id,
      estado:
        intento.estado === 'REEMBOLSO_PENDIENTE'
          ? ('REEMBOLSANDO' as const)
          : intento.estado,
      paquete: intento.nombrePaquete,
      total: intento.precio.toFixed(2),
      esPrueba: intento.esPrueba,
      mensaje:
        intento.estado === 'REEMBOLSADO' ||
        intento.estado === 'REEMBOLSO_PENDIENTE'
          ? (intento.mensajeReembolso ??
            MENSAJE_POR_MOTIVO.PAQUETE_NO_DISPONIBLE)
          : null,
      compra: null as null | {
        enCola: boolean;
        empiezaEl: string | null;
        venceEl: string | null;
        clases: number | null;
      },
    };
    if (intento.estado !== 'PAGADO' || !intento.compraId) return base;
    const ahora = new Date();
    const filas = await this.db(s.tenant.id).$transaction(async (tx) => {
      await bloquearSocio(tx, s.tenant.id, s.socio.id);
      return alDia(tx, s.socio.id, ahora);
    });
    const res = resolverCompras(filas.map(aBase), ahora);
    const v = res.estadoDe(intento.compraId);
    const fila = filas.find((f) => f.id === intento.compraId);
    if (!v || !fila) return base;
    const enCola = v.estado === 'EN_COLA';
    const fin = res.vigentes
      .map((x) => finEfectivo(x))
      .sort()
      .at(-1);
    return {
      ...base,
      compra: {
        enCola,
        empiezaEl: enCola ? (fin ? sumarDiasFecha(fin, 1) : null) : v.inicioDia,
        venceEl: v.finDia,
        clases: fila.clasesTotales,
      },
    };
  }

  /**
   * El último reembolso que el socio debe ver en su inicio: el automático de los últimos 7 días, o el de un paquete que el gimnasio
   * reembolsó en los últimos 30 (así no desaparece sin explicación).
   */
  async reembolsoReciente(s: SesionDeSocio, ahora: Date) {
    const hace = (dias: number) =>
      new Date(ahora.getTime() - dias * 86_400_000);
    const filas = await this.db(s.tenant.id).intentoPagoPaquete.findMany({
      where: {
        socioId: s.socio.id,
        OR: [
          {
            compraId: null,
            estado: { in: ['REEMBOLSADO', 'REEMBOLSO_PENDIENTE'] },
            pagadoAt: { gte: hace(7) },
          },
          {
            compraId: { not: null },
            estado: 'REEMBOLSADO',
            compra: { estado: 'ANULADA', cerradaAt: { gte: hace(30) } },
          },
        ],
      },
      include: { compra: { select: { cerradaAt: true } } },
    });
    const cuando = (f: (typeof filas)[number]) =>
      (f.compra?.cerradaAt ?? f.pagadoAt ?? f.creadoAt).getTime();
    const r = filas.sort((a, b) => cuando(b) - cuando(a))[0];
    return r
      ? {
          id: r.id,
          paquete: r.nombrePaquete,
          total: r.precio.toFixed(2),
          mensaje:
            r.mensajeReembolso ?? MENSAJE_POR_MOTIVO.PAQUETE_NO_DISPONIBLE,
        }
      : null;
  }

  /** ¿Puede ver la clase de prueba? (para ocultarla a quien no califica). */
  async puedeVerPrueba(tenantId: string, socioId: string, ahora: Date) {
    return this.db(tenantId).$transaction(async (tx) => {
      const socio = await tx.socioGimnasio.findFirst({
        where: { id: socioId },
      });
      if (!socio) return { elegible: false, yaUsada: false };
      const filas = await alDia(tx, socioId, ahora);
      return {
        elegible: esPruebaElegible(filas, socio.telefonoVerificadoAt),
        yaUsada: filas.some((c) => c.esPrueba && c.estado !== 'DESHECHA'),
      };
    });
  }

  // ───────────────────────── Webhook de Stripe ─────────────────────────

  /**
   * Un evento `payment_intent.*` de un cobro de gimnasio (el webhook compartido lo deriva aquí por los metadatos). Cualquier
   * fallo se relanza: Stripe reintenta, y todo lo de aquí es idempotente.
   */
  async procesarEvento(tipo: string, pi: Stripe.PaymentIntent) {
    const intento = await this.buscarIntento(pi);
    if (!intento) {
      if (tipo === 'payment_intent.succeeded') await this.avisarSinIntento(pi);
      return;
    }
    if (tipo === 'payment_intent.succeeded') {
      await this.confirmarPago(intento.id, pi);
      return;
    }
    if (tipo === 'payment_intent.payment_failed') {
      // Rechazo esperado: el intento sigue abierto para que el socio pruebe otra tarjeta.
      this.logger.log(
        `Pago de gimnasio rechazado intento=${intento.id} código=${pi.last_payment_error?.code ?? '-'}`,
      );
      return;
    }
    if (tipo === 'payment_intent.canceled') {
      await this.prisma.intentoPagoPaquete.updateMany({
        where: { id: intento.id, estado: 'PENDIENTE' },
        data: {
          estado: 'CANCELADO',
          pendienteDe: null,
          canceladoAt: new Date(),
        },
      });
    }
  }

  /** Un cobro exitoso sin intento se reporta, salvo que sea de prueba y de otro ambiente (docs/monitoreo.md). Nunca lanza. */
  private async avisarSinIntento(pi: Stripe.PaymentIntent) {
    const negocio = await buscarNegocioDeCobro(
      this.prisma,
      pi.metadata,
      (detalle) =>
        this.logger.warn(
          `No se pudo resolver el negocio del PaymentIntent ${pi.id}: ${detalle}`,
        ),
    );
    if (esCobroAjeno(pi, negocio)) {
      this.logger.log(
        `Cobro de prueba ajeno (su negocio no existe aquí): PaymentIntent ${pi.id}, no se reporta`,
      );
      return;
    }
    this.logger.error(`Cobro de gimnasio sin intento: PaymentIntent ${pi.id}`);
    reportar(
      new Error(`Cobro de gimnasio sin intento (PaymentIntent ${pi.id})`),
      {
        paso: 'cobro_sin_pedido',
        clave: pi.id,
        negocio: pi.metadata?.slug,
      },
    );
  }

  private async buscarIntento(pi: Stripe.PaymentIntent) {
    const id = pi.metadata?.intentoId;
    const intento = await this.prisma.intentoPagoPaquete.findFirst({
      where: id
        ? { OR: [{ stripePaymentIntentId: pi.id }, { id }] }
        : { stripePaymentIntentId: pi.id },
    });
    // El intento y el cobro tienen que ser del mismo negocio y, si el intento ya conoce su cobro, del mismo cobro.
    if (!intento) return null;
    if (pi.metadata?.tenantId && pi.metadata.tenantId !== intento.tenantId)
      return null;
    if (
      intento.stripePaymentIntentId &&
      intento.stripePaymentIntentId !== pi.id
    )
      return null;
    return intento;
  }

  /**
   * El pago llegó: crea la compra (o decide reembolsar) bajo el candado del socio, con las mismas reglas que al crear el intento.
   * Idempotente: un intento ya pagado o reembolsado no se vuelve a tocar, así un `succeeded` repetido no reactiva un paquete.
   */
  async confirmarPago(intentoId: string, pi: Stripe.PaymentIntent) {
    const inicial = await this.prisma.intentoPagoPaquete.findFirst({
      where: { id: intentoId },
    });
    if (!inicial) return;
    const db = this.db(inicial.tenantId);

    const reembolsar = await db.$transaction(async (tx) => {
      await bloquearSocio(tx, inicial.tenantId, inicial.socioId);
      const intento = await tx.intentoPagoPaquete.findFirst({
        where: { id: intentoId },
      });
      if (
        !intento ||
        intento.estado === 'PAGADO' ||
        intento.estado === 'REEMBOLSADO'
      )
        return false;
      if (intento.estado === 'REEMBOLSO_PENDIENTE') return true;

      const ahora = new Date();
      const motivo = await this.motivoDeChoque(tx, intento, pi, ahora);
      if (motivo) {
        await tx.intentoPagoPaquete.update({
          where: { id: intento.id },
          data: {
            estado: 'REEMBOLSO_PENDIENTE',
            pendienteDe: null,
            pagadoAt: ahora,
            stripePaymentIntentId: intento.stripePaymentIntentId ?? pi.id,
            motivoReembolso: motivo,
            mensajeReembolso: MENSAJE_POR_MOTIVO[motivo],
          },
        });
        return true;
      }

      const filas = await alDia(tx, intento.socioId, ahora);
      const socio = await tx.socioGimnasio.findFirstOrThrow({
        where: { id: intento.socioId },
      });
      const paquete = await tx.paquete.findFirstOrThrow({
        where: { id: intento.paqueteId },
      });
      const decision = revisarCompraConTarjeta(
        filas,
        paquete,
        socio.telefonoVerificadoAt,
        ahora,
      );
      const compra = await tx.compraPaquete.create({
        data: {
          socioId: intento.socioId,
          paqueteId: intento.paqueteId,
          llave: `pago:${intento.id}`,
          // En línea: quien «confirma» es el propio socio al pagar, no recepción.
          origen: 'EN_LINEA',
          nombrePaquete: intento.nombrePaquete,
          precio: intento.precio,
          clasesTotales: intento.clases,
          vigenciaDias: intento.vigenciaDias,
          esPrueba: intento.esPrueba,
          inicioDia:
            decision.tipo === 'ACTIVAR' ? aDate(decision.inicioDia) : null,
          confirmadaAt: ahora,
          confirmadaPorId: intento.socioId,
        } as never,
      });
      // Si había pedido un paquete para pagar en recepción, esa solicitud ya no aplica.
      const pendiente = await pendienteViva(tx, intento.socioId, ahora);
      const abierta =
        pendiente ??
        (await tx.solicitudPaquete.findFirst({
          where: { pendienteDe: intento.socioId },
        }));
      if (abierta)
        await tx.solicitudPaquete.update({
          where: { id: abierta.id },
          data: {
            estado: 'DESCARTADA',
            pendienteDe: null,
            resueltaAt: ahora,
            resueltaPorId: intento.socioId,
            resueltaPorOrigen: 'SOCIO',
            motivo: 'Se pagó otro paquete con tarjeta.',
          },
        });
      await tx.intentoPagoPaquete.update({
        where: { id: intento.id },
        data: {
          estado: 'PAGADO',
          pendienteDe: null,
          pagadoAt: ahora,
          compraId: compra.id,
          stripePaymentIntentId: intento.stripePaymentIntentId ?? pi.id,
        },
      });
      return false;
    });

    if (reembolsar) await this.reembolsar(intentoId);
  }

  /** Por qué este pago ya no se puede activar, o null si sí se puede. */
  private async motivoDeChoque(
    tx: TxCliente,
    intento: IntentoPagoPaqueteModel,
    pi: Stripe.PaymentIntent,
    ahora: Date,
  ): Promise<MotivoReembolso | null> {
    if (pi.amount !== Math.round(Number(intento.precio) * 100))
      return 'MONTO_DISTINTO';
    const paquete = await tx.paquete.findFirst({
      where: { id: intento.paqueteId },
    });
    if (!paquete) return 'PAQUETE_NO_DISPONIBLE';
    const socio = await tx.socioGimnasio.findFirst({
      where: { id: intento.socioId },
    });
    if (!socio) return 'PAQUETE_NO_DISPONIBLE';
    const filas = await alDia(tx, intento.socioId, ahora);
    try {
      revisarCompraConTarjeta(
        filas,
        { ...paquete, nombre: intento.nombrePaquete },
        socio.telefonoVerificadoAt,
        ahora,
      );
      return null;
    } catch (e) {
      const codigo = codigoDeConflicto(e);
      if (codigo) return codigo;
      throw e;
    }
  }

  /**
   * Reembolso total del cobro (a la cuenta del gimnasio se le revierte la transferencia). Llave de idempotencia fija: repetirlo no
   * devuelve dos veces. Si Stripe falla el intento queda «reembolso pendiente», se relanza el error (Stripe reintenta el webhook)
   * y se reporta.
   */
  async reembolsar(intentoId: string) {
    const intento = await this.prisma.intentoPagoPaquete.findFirst({
      where: { id: intentoId },
    });
    if (
      !intento ||
      intento.estado !== 'REEMBOLSO_PENDIENTE' ||
      !intento.stripePaymentIntentId
    )
      return;
    let refundId: string;
    try {
      const refund = await this.stripe.client.refunds.create(
        {
          payment_intent: intento.stripePaymentIntentId,
          reverse_transfer: true,
          ...(await devolverComision(
            this.stripe.client,
            intento.stripePaymentIntentId,
          )),
          metadata: {
            intentoId: intento.id,
            motivo: intento.motivoReembolso ?? '',
          },
        },
        { idempotencyKey: `gim-reembolso-${intento.id}` },
      );
      refundId = refund.id;
    } catch (err) {
      this.logger.error(
        `No se pudo reembolsar el intento ${intento.id}: ${mensajeSeguro(err)}`,
      );
      reportar(err, {
        paso: 'webhook_stripe',
        clave: 'reembolso automático de gimnasio',
        negocio: intento.tenantId,
      });
      throw err;
    }
    const { count } = await this.prisma.intentoPagoPaquete.updateMany({
      where: { id: intento.id, estado: 'REEMBOLSO_PENDIENTE' },
      data: {
        estado: 'REEMBOLSADO',
        stripeRefundId: refundId,
        reembolsadoAt: new Date(),
      },
    });
    if (count === 1) await this.avisarReembolso(intento);
  }

  /** Aviso por correo a Gerente y Dueño (los avisos por WhatsApp son de la etapa 6). Nunca lanza; además queda en el panel. */
  private async avisarReembolso(intento: IntentoPagoPaqueteModel) {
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
      const motivo =
        MENSAJE_POR_MOTIVO[
          (intento.motivoReembolso as MotivoReembolso) ??
            'PAQUETE_NO_DISPONIBLE'
        ] ?? MENSAJE_POR_MOTIVO.PAQUETE_NO_DISPONIBLE;
      for (const u of usuarios)
        await this.correo.enviar(u.email, {
          asunto: 'Reembolsamos un pago con tarjeta',
          titulo: 'Reembolso automático',
          parrafos: [
            `${socio?.nombre ?? 'Un socio'} pagó «${intento.nombrePaquete}» ($${intento.precio.toFixed(2)} MXN) con tarjeta y el paquete no se pudo activar, así que el pago se reembolsó solo.`,
            motivo,
            'Puedes verlo en «Hoy» dentro del panel.',
          ],
        });
    } catch (err) {
      this.logger.warn(
        `No se pudo avisar del reembolso ${intento.id}: ${mensajeSeguro(err)}`,
      );
    }
  }

  // ───────────────────────── Panel ─────────────────────────

  /** Reembolsos automáticos de los últimos 30 días (Gerente y Dueño). */
  async reembolsosAutomaticos(
    tenantId: string,
    ahora = new Date(),
  ): Promise<ReembolsoAutomatico[]> {
    const desde = new Date(ahora.getTime() - 30 * 86_400_000);
    const filas = await this.db(tenantId).intentoPagoPaquete.findMany({
      where: {
        compraId: null,
        estado: { in: ['REEMBOLSADO', 'REEMBOLSO_PENDIENTE'] },
        pagadoAt: { gte: desde },
      },
      include: { socio: { select: { nombre: true } } },
      orderBy: [{ pagadoAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return filas.map((r) => ({
      id: r.id,
      socio: r.socio.nombre,
      paquete: r.nombrePaquete,
      precio: r.precio.toFixed(2),
      motivo: r.motivoReembolso ?? 'PAQUETE_NO_DISPONIBLE',
      mensaje: r.mensajeReembolso ?? '',
      fecha: fechaEnMexico(r.pagadoAt ?? r.creadoAt),
      reembolsado: r.estado === 'REEMBOLSADO',
    }));
  }

  // ───────────────────────── Intentos sin pagar ─────────────────────────

  /**
   * Cancela los intentos abiertos cuyas 2 horas ya pasaron. Si Stripe dice que el cobro ya se pagó (o va en proceso) no se toca:
   * lo cierra el webhook. No cuenta en nada: un intento nunca fue una compra.
   */
  async caducar(ahora = new Date()) {
    const vencidos = await this.prisma.intentoPagoPaquete.findMany({
      where: { estado: 'PENDIENTE', caducaAt: { lte: ahora } },
      orderBy: { caducaAt: 'asc' },
      take: 200,
    });
    let cancelados = 0;
    for (const i of vencidos) {
      if (
        i.stripePaymentIntentId &&
        !(await this.cancelarCobro(i.stripePaymentIntentId))
      )
        continue;
      const { count } = await this.prisma.intentoPagoPaquete.updateMany({
        where: { id: i.id, estado: 'PENDIENTE' },
        data: { estado: 'CANCELADO', pendienteDe: null, canceladoAt: ahora },
      });
      cancelados += count;
    }
    return { cancelados };
  }
}
