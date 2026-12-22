import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { corsOrigins } from '../common/cors';
import { MSG_SIN_METODO_ACTIVO, tarjetaDisponible } from '../common/metodos-pago';
import { normalizarHorarioSemana } from '../common/horario';
import { generateApiKey } from '../common/api-key';
import { normalizarNumeroAtencion } from '../common/telefono';
import { resolverMensajeBienvenida } from '../common/mensaje-bienvenida';
import {
  normalizarVentanaRecepcion,
  ventanaDesdeTenant,
} from '../common/ventana-recepcion-b2b';
import {
  MODALIDADES_COBRO,
  normalizarModalidades,
  validarModalidadesActivas,
} from '../common/modalidades-cobro';
import { MSG_APAGAR_EFECTIVO_SIN_TARJETA } from '../common/pago-efectivo';
import { ClienteCanal, EstadoTienda, Role, TipoStorefront } from '../../generated/prisma/enums';
import { CODIGO_FALTAN_PASOS, faltantesParaPublicar, SELECT_REQUISITOS } from './publicacion';
import { iniciarCuentaAlPublicar, leerConfigPlataforma, presentarCuenta, SELECT_CUENTA, type CuentaTenant } from '../plataforma/cuenta';
import { reportarAviso } from '../monitoreo/monitoreo';
import { TIPOS_COMERCIO, exigirTipo } from '../common/tipo-negocio';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { UpdateNegocioDto } from './dto/update-negocio.dto';
import type {
  DiaSemana,
  FacturacionModo,
  GiroNegocio,
} from '../../generated/prisma/enums';

const SETTINGS_SELECT = {
  nombre: true,
  giroNegocio: true,
  mensajeBienvenida: true,
  horarioAtencion: true,
  ubicacion: true,
  botApiKey: true,
  botWebhookUrl: true,
  botWebhookSecret: true,
  candadoMarketingDias: true,
  anticipacionPickupMinutos: true,
  anticipacionDomicilioMinutos: true,
  diasMaxAgendarPickup: true,
  diasMaxAgendarDomicilio: true,
  facturacionModo: true,
  aceptaEfectivo: true,
  aceptaTarjeta: true,
  stripeContactEmail: true,
  // Read-only here — never accepted by UpdateTenantDto. stripeAccountId is
  // set by createOrContinueStripeAccount; charges/payoutsEnabled are only
  // ever refreshed from Stripe itself (getStripeStatus, the webhook), never
  // written by a settings save.
  stripeAccountId: true,
  stripeChargesEnabled: true,
  stripePayoutsEnabled: true,
  modalidadesCobroB2b: true,
  pedidoB2bMinimoPiezas: true,
  pedidoB2bVentanaAperturaDia: true,
  pedidoB2bVentanaAperturaHora: true,
  pedidoB2bVentanaCierreDia: true,
  pedidoB2bVentanaCierreHora: true,
  portalHoraEntrega: true,
  portalHorasAgregarDia: true,
  portalHorasModificar: true,
  portalHorizonteSemanas: true,
  numeroAtencion: true,
  estadoTienda: true,
  publicadaAt: true,
  ...SELECT_CUENTA,
} as const;

// Subconjunto que ve y edita el Gerente (Ajustes → Información del negocio): nada de llaves, Stripe, facturación, mayoreo ni giro.
const NEGOCIO_SELECT = {
  mensajeBienvenida: true,
  horarioAtencion: true,
  ubicacion: true,
  estadoTienda: true,
  publicadaAt: true,
  ...SELECT_CUENTA,
} as const;

const API_BASE_URL_DEFAULT = 'http://localhost:3001';

@Injectable()
export class TenantService {
  private readonly logger = new Logger(TenantService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
    private readonly configService: ConfigService,
  ) {}

  async getMine(tenantId: string) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: SETTINGS_SELECT,
    });
    return this.present(tenant);
  }

  // El giro es exclusivo del Admin: para cualquier otro rol ni se lee de la base ni se escribe, y la clave no sale en la respuesta.
  async getNegocio(tenantId: string, rol: Role) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { ...NEGOCIO_SELECT, giroNegocio: rol === Role.DUENO },
    });
    return this.presentNegocio(tenant, rol);
  }

  async updateNegocio(tenantId: string, rol: Role, dto: UpdateNegocioDto) {
    const tenant = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        // Mismo criterio que updateMine: un textarea vacío vuelve a null para que se aplique el mensaje por defecto.
        mensajeBienvenida:
          dto.mensajeBienvenida !== undefined
            ? dto.mensajeBienvenida.trim() || null
            : undefined,
        horarioAtencion: dto.horarioAtencion
          ? (normalizarHorarioSemana(dto.horarioAtencion) as any)
          : undefined,
        ubicacion: dto.ubicacion,
        giroNegocio: rol === Role.DUENO ? dto.giroNegocio : undefined,
      },
      select: { ...NEGOCIO_SELECT, giroNegocio: rol === Role.DUENO },
    });
    return this.presentNegocio(tenant, rol);
  }

  private async presentNegocio(
    tenant: CuentaTenant & {
      giroNegocio?: GiroNegocio | null;
      mensajeBienvenida: string | null;
      horarioAtencion: unknown;
      ubicacion: string | null;
      estadoTienda: EstadoTienda;
      publicadaAt: Date | null;
    },
    rol: Role,
  ) {
    return {
      ...(rol === Role.DUENO
        ? { giroNegocio: tenant.giroNegocio ?? null }
        : {}),
      mensajeBienvenida: resolverMensajeBienvenida(tenant.mensajeBienvenida),
      horarioAtencion: tenant.horarioAtencion,
      ubicacion: tenant.ubicacion,
      estadoTienda: tenant.estadoTienda,
      publicadaAt: tenant.publicadaAt,
      cuenta: presentarCuenta(tenant, await leerConfigPlataforma(this.prisma)),
    };
  }

  /**
   * POST /tenant/me/publicar (solo Admin). Idempotente y sin requisitos (puede publicarse vacía): la transición es un
   * updateMany condicionado a BORRADOR, así que una tienda ya publicada no cambia (ni `publicadaAt`) ni siquiera con dos
   * peticiones simultáneas. Solo la petición que de verdad publica (count = 1) arranca la prueba gratis del negocio
   * (iniciarCuentaAlPublicar): publicar de nuevo nunca la reinicia ni la extiende. No existe la acción contraria por ahora.
   */
  /** `ganada`: esta petición fue la que publicó (la única que arranca la prueba y manda la bienvenida). */
  async publicar(tenantId: string, alGanar?: () => void) {
    const antes = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: SELECT_REQUISITOS,
    });
    // Un tipo desconocido no publica nada (ni arranca prueba ni plan): se rechaza (403).
    exigirTipo(antes.tipoStorefront, TIPOS_COMERCIO, 'publicar la tienda', {
      negocio: tenantId,
    });
    if (
      antes.estadoTienda === EstadoTienda.BORRADOR &&
      antes.tipoStorefront === TipoStorefront.RETAIL_B2C
    ) {
      const faltan = faltantesParaPublicar(antes);
      if (faltan.length > 0)
        throw new ConflictException({
          statusCode: 409,
          code: CODIGO_FALTAN_PASOS,
          message: `Antes de publicar falta: ${faltan.map((f) => f.titulo).join(', ')}.`,
          faltan,
        });
    }
    const { ganada, sinPlanPorDefecto } = await this.prisma.$transaction(async (tx) => {
      const ahora = new Date();
      // La condición en la base hace que dos peticiones a la vez no publiquen dos veces. Publicar termina el alta.
      const r = await tx.tenant.updateMany({
        where: { id: tenantId, estadoTienda: EstadoTienda.BORRADOR },
        data: { estadoTienda: EstadoTienda.PUBLICADA, publicadaAt: ahora, pasoAlta: null },
      });
      if (r.count !== 1) return { ganada: false, sinPlanPorDefecto: false };
      return { ganada: true, ...(await iniciarCuentaAlPublicar(tx, tenantId, ahora)) };
    });
    if (sinPlanPorDefecto) reportarAviso('publicó una tienda sin plan por defecto configurado', { negocio: tenantId });
    if (ganada) alGanar?.();
    return this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { estadoTienda: true, publicadaAt: true, estadoCuenta: true, pruebaTerminaAt: true },
    });
  }

  async updateMine(tenantId: string, dto: UpdateTenantDto) {
    // botApiKey (like slug/nombre) is intentionally absent from UpdateTenantDto,
    // so there's nothing to strip here — the global ValidationPipe's whitelist
    // already drops it if a client sends it. Regeneration is a separate,
    // deliberate action (see regenerateBotKey), not a side effect of a
    // routine settings save.
    const ventana = normalizarVentanaRecepcion(dto.ventanaRecepcionB2b);
    const modalidadesCobroB2b =
      dto.modalidadesCobroB2b !== undefined
        ? await this.resolverModalidadesActivas(
            tenantId,
            dto.modalidadesCobroB2b,
          )
        : undefined;
    if (dto.aceptaEfectivo === false || dto.aceptaTarjeta === false) {
      await this.validarMetodosDePago(tenantId, dto);
    }
    const tenant = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        // Normalize a cleared textarea back to null instead of storing "",
        // so getMine() re-applies the default next time instead of showing blank.
        mensajeBienvenida:
          dto.mensajeBienvenida !== undefined
            ? dto.mensajeBienvenida.trim() || null
            : undefined,
        horarioAtencion: dto.horarioAtencion
          ? (normalizarHorarioSemana(dto.horarioAtencion) as any)
          : undefined,
        ubicacion: dto.ubicacion,
        giroNegocio: dto.giroNegocio,
        facturacionModo: dto.facturacionModo,
        aceptaEfectivo: dto.aceptaEfectivo,
        aceptaTarjeta: dto.aceptaTarjeta,
        stripeContactEmail: dto.stripeContactEmail,
        modalidadesCobroB2b,
        pedidoB2bMinimoPiezas: dto.pedidoB2bMinimoPiezas,
        pedidoB2bVentanaAperturaDia: ventana?.pedidoB2bVentanaAperturaDia,
        pedidoB2bVentanaAperturaHora: ventana?.pedidoB2bVentanaAperturaHora,
        pedidoB2bVentanaCierreDia: ventana?.pedidoB2bVentanaCierreDia,
        pedidoB2bVentanaCierreHora: ventana?.pedidoB2bVentanaCierreHora,
        botWebhookUrl: dto.botWebhookUrl,
        botWebhookSecret: dto.botWebhookSecret,
        candadoMarketingDias: dto.candadoMarketingDias,
        anticipacionPickupMinutos: dto.anticipacionPickupMinutos,
        anticipacionDomicilioMinutos: dto.anticipacionDomicilioMinutos,
        diasMaxAgendarPickup: dto.diasMaxAgendarPickup,
        diasMaxAgendarDomicilio: dto.diasMaxAgendarDomicilio,
        portalHoraEntrega: dto.portalHoraEntrega,
        portalHorasAgregarDia: dto.portalHorasAgregarDia,
        portalHorasModificar: dto.portalHorasModificar,
        portalHorizonteSemanas: dto.portalHorizonteSemanas,
        numeroAtencion:
          dto.numeroAtencion !== undefined
            ? normalizarNumeroAtencion(dto.numeroAtencion)
            : undefined,
      },
      select: SETTINGS_SELECT,
    });
    return this.present(tenant);
  }

  /**
   * Siempre queda al menos un método: apagar efectivo exige tarjeta disponible (Stripe con cobros y sin apagar), y apagar
   * la tarjeta exige efectivo encendido. Solo menudeo.
   */
  private async validarMetodosDePago(tenantId: string, dto: UpdateTenantDto) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        tipoStorefront: true,
        aceptaEfectivo: true,
        aceptaTarjeta: true,
        stripeAccountId: true,
        stripeChargesEnabled: true,
      },
    });
    if (t.tipoStorefront !== 'RETAIL_B2C') {
      throw new BadRequestException('Los métodos de pago solo se configuran en negocios de menudeo');
    }
    const efectivo = dto.aceptaEfectivo ?? t.aceptaEfectivo;
    const tarjeta = tarjetaDisponible({ ...t, aceptaTarjeta: dto.aceptaTarjeta ?? t.aceptaTarjeta });
    if (efectivo || tarjeta) return;
    throw new ConflictException(
      dto.aceptaEfectivo === false ? MSG_APAGAR_EFECTIVO_SIN_TARJETA : MSG_SIN_METODO_ACTIVO,
    );
  }

  /**
   * Valida las modalidades que se quieren dejar activas: al menos una (cualquier vía), conocidas y solo en negocios de
   * mayoreo. El DTO ya lo exige; esto cubre cualquier otro llamador del servicio.
   */
  private async resolverModalidadesActivas(tenantId: string, raw: unknown) {
    const activas = validarModalidadesActivas(raw);
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { tipoStorefront: true },
    });
    if (t.tipoStorefront !== 'RETAIL_B2B') {
      throw new BadRequestException(
        'Las modalidades de cobro solo aplican a negocios de mayoreo',
      );
    }
    return activas;
  }

  /**
   * Cuántos clientes B2B activos (sin baja) usan cada modalidad. Informativo: la interfaz lo muestra antes de confirmar que
   * se desactiva una modalidad en uso. No se exige exactitud al guardar.
   */
  async usoModalidadesCobro(tenantId: string) {
    const filas = await this.prisma.cliente.groupBy({
      by: ['modalidadPago'],
      where: { tenantId, canal: ClienteCanal.B2B, bajaAt: null },
      _count: { _all: true },
    });
    const uso: Record<string, number> = {};
    for (const m of MODALIDADES_COBRO) uso[m] = 0;
    for (const f of filas) {
      if (f.modalidadPago) uso[f.modalidadPago] = f._count._all;
    }
    return uso;
  }

  async regenerateBotKey(tenantId: string) {
    const tenant = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { botApiKey: generateApiKey() },
      select: SETTINGS_SELECT,
    });
    return this.present(tenant);
  }

  /**
   * POST /tenant/me/stripe-account. Same account-creation logic that used to
   * live in InternalService.createStripeAccount (moved here now that it's a
   * Dueño-initiated action, not a server-to-server call — see CLAUDE.md),
   * plus the "onboarding got left half-done" case that endpoint didn't
   * handle: if the tenant already has a stripeAccountId but isn't fully
   * enabled yet, this generates a fresh account link for that *same* account
   * instead of erroring — no separate "resume onboarding" endpoint needed.
   */
  async createOrContinueStripeAccount(
    tenantId: string,
    opciones: { destino?: 'alta' | 'ajustes' | 'gimnasio'; origen?: string; correoRespaldo?: string } = {},
  ) {
    this.exigirStripe();
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
    });

    if (
      tenant.stripeAccountId &&
      tenant.stripeChargesEnabled &&
      tenant.stripePayoutsEnabled
    ) {
      throw new ConflictException(
        'Este negocio ya está completamente conectado con Stripe',
      );
    }

    let accountId = tenant.stripeAccountId;
    // En el alta no se pide el correo de Stripe: se usa el del Admin (se puede cambiar en Ajustes → Pagos).
    const correo =
      tenant.stripeContactEmail ??
      (opciones.destino === 'alta' || opciones.destino === 'gimnasio' ? opciones.correoRespaldo : undefined);

    if (!accountId) {
      // configuration.recipient requires a contact email on the account —
      // confirmed by testing (400 naming exactly this requirement). No
      // default/backfill exists on purpose, so this 400 is what forces
      // stripeContactEmail to be filled in (via PATCH /tenant/me) before
      // onboarding can start.
      if (!correo) {
        throw new BadRequestException(
          'Configura primero el correo de contacto para Stripe, requerido para crear la cuenta',
        );
      }

      // Two separate configurations, each with its own capability namespace:
      // `merchant` (card_payments — charging the customer) and `recipient`
      // (stripe_balance.stripe_transfers — receiving that money into the
      // account's own Stripe balance, a prerequisite for payouts). See
      // CLAUDE.md for why stripe_balance lives under recipient, not merchant.
      const account = await this.conStripe(() => this.stripeService.client.v2.core.accounts.create({
        dashboard: 'express',
        contact_email: correo,
        identity: { country: 'mx' },
        // v2's equivalent of v1's controller.fees.payer/controller.losses.payments
        // ("application" = the platform pays Stripe's fees / absorbs losses,
        // not the connected account).
        defaults: {
          responsibilities: {
            fees_collector: 'application_express',
            losses_collector: 'application',
          },
        },
        configuration: {
          merchant: {
            capabilities: {
              card_payments: { requested: true },
            },
          },
          recipient: {
            capabilities: {
              stripe_balance: { stripe_transfers: { requested: true } },
            },
          },
        },
      }));

      await this.prisma.tenant.update({
        where: { id: tenant.id },
        data: { stripeAccountId: account.id, stripeContactEmail: correo },
      });
      accountId = account.id;
    }

    const apiBaseUrl =
      this.configService.get<string>('API_BASE_URL') ?? API_BASE_URL_DEFAULT;
    // Stripe regresa al panel desde el que se pidió (solo orígenes de CORS_ORIGINS y rutas fijas: la URL no lleva datos
    // del negocio, que siempre sale de la sesión). Sin origen reconocido quedan las páginas simples de la API.
    const panel = opciones.origen && corsOrigins().includes(opciones.origen) ? opciones.origen : null;
    const rutaDeRegreso =
      opciones.destino === 'alta'
        ? '/registrar-negocio'
        : opciones.destino === 'gimnasio'
          ? '/dashboard/gimnasio/ajustes/pagos'
          : '/dashboard/ajustes/pagos';
    const pantalla = panel ? `${panel}${rutaDeRegreso}` : null;
    const cuenta = accountId;
    const accountLink = await this.conStripe(() =>
      this.stripeService.client.v2.core.accountLinks.create({
        account: cuenta,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: {
            configurations: ['merchant', 'recipient'],
            return_url: pantalla ? `${pantalla}?stripe=volvio` : `${apiBaseUrl}/internal/stripe/onboarding-complete`,
            refresh_url: pantalla ? `${pantalla}?stripe=expirado` : `${apiBaseUrl}/internal/stripe/onboarding-refresh`,
          },
        },
      }),
    );

    // Conectar es pedir la tarjeta: si estaba apagada, se enciende (la tienda la ofrece cuando Stripe habilite cobros).
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { aceptaTarjeta: true } });

    return { url: accountLink.url };
  }

  /**
   * GET /tenant/me/stripe-status. Same logic that used to live in
   * InternalService.getStripeStatus, adapted to tenantId instead of slug —
   * live status straight from Stripe (never trusted as stale), refreshing
   * Tenant.stripeChargesEnabled/stripePayoutsEnabled with whatever it finds.
   */
  async getStripeStatus(tenantId: string) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { id: true, stripeAccountId: true },
    });
    if (!tenant.stripeAccountId) {
      return { estado: 'sin_cuenta' as const, configurado: this.stripeService.configurado !== false };
    }

    this.exigirStripe();
    const cuenta = tenant.stripeAccountId;
    const account = await this.conStripe(() =>
      this.stripeService.client.v2.core.accounts.retrieve(cuenta, {
        include: ['configuration.merchant', 'configuration.recipient'],
      }),
    );

    const chargesEnabled =
      account.configuration?.merchant?.capabilities?.card_payments?.status ===
      'active';
    const payoutsEnabled =
      account.configuration?.recipient?.capabilities?.stripe_balance?.payouts
        ?.status === 'active';

    await this.prisma.tenant.update({
      where: { id: tenant.id },
      data: {
        stripeChargesEnabled: chargesEnabled,
        stripePayoutsEnabled: payoutsEnabled,
      },
    });

    return {
      estado: 'con_cuenta' as const,
      stripeAccountId: tenant.stripeAccountId,
      chargesEnabled,
      payoutsEnabled,
      configurado: true,
    };
  }

  private exigirStripe() {
    if (this.stripeService.configurado === false) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        error: 'Service Unavailable',
        code: 'STRIPE_NO_CONFIGURADO',
        message: 'El pago en línea no está disponible por ahora.',
      });
    }
  }

  /** Un fallo de Stripe se registra y llega como un aviso entendible, no como error interno. */
  private async conStripe<T>(llamada: () => Promise<T>): Promise<T> {
    try {
      return await llamada();
    } catch (err) {
      this.logger.error(`Stripe: ${err instanceof Error ? err.message : String(err)}`);
      throw new ServiceUnavailableException({
        statusCode: 503,
        error: 'Service Unavailable',
        code: 'STRIPE_NO_DISPONIBLE',
        message: 'No pudimos comunicarnos con Stripe. Intenta de nuevo en un momento.',
      });
    }
  }

  private async present(tenant: CuentaTenant & {
    nombre: string;
    giroNegocio: GiroNegocio | null;
    mensajeBienvenida: string | null;
    horarioAtencion: unknown;
    ubicacion: string | null;
    botApiKey: string;
    botWebhookUrl: string | null;
    botWebhookSecret: string | null;
    candadoMarketingDias: number | null;
    anticipacionPickupMinutos: number;
    anticipacionDomicilioMinutos: number;
    diasMaxAgendarPickup: number;
    diasMaxAgendarDomicilio: number;
    facturacionModo: FacturacionModo;
    aceptaEfectivo: boolean;
    aceptaTarjeta: boolean;
    stripeContactEmail: string | null;
    stripeAccountId: string | null;
    stripeChargesEnabled: boolean;
    stripePayoutsEnabled: boolean;
    modalidadesCobroB2b: unknown;
    pedidoB2bMinimoPiezas: number;
    pedidoB2bVentanaAperturaDia: DiaSemana | null;
    pedidoB2bVentanaAperturaHora: string | null;
    pedidoB2bVentanaCierreDia: DiaSemana | null;
    pedidoB2bVentanaCierreHora: string | null;
    portalHoraEntrega: string;
    portalHorasAgregarDia: number;
    portalHorasModificar: number;
    portalHorizonteSemanas: number;
    numeroAtencion: string | null;
    estadoTienda: EstadoTienda;
    publicadaAt: Date | null;
  }) {
    return {
      nombre: tenant.nombre,
      giroNegocio: tenant.giroNegocio,
      mensajeBienvenida: resolverMensajeBienvenida(tenant.mensajeBienvenida),
      horarioAtencion: tenant.horarioAtencion,
      ubicacion: tenant.ubicacion,
      stripeContactEmail: tenant.stripeContactEmail,
      botApiKey: tenant.botApiKey,
      botWebhookUrl: tenant.botWebhookUrl,
      botWebhookSecret: tenant.botWebhookSecret,
      candadoMarketingDias: tenant.candadoMarketingDias,
      anticipacionPickupMinutos: tenant.anticipacionPickupMinutos,
      anticipacionDomicilioMinutos: tenant.anticipacionDomicilioMinutos,
      diasMaxAgendarPickup: tenant.diasMaxAgendarPickup,
      diasMaxAgendarDomicilio: tenant.diasMaxAgendarDomicilio,
      facturacionModo: tenant.facturacionModo,
      aceptaEfectivo: tenant.aceptaEfectivo,
      aceptaTarjeta: tenant.aceptaTarjeta,
      stripeAccountId: tenant.stripeAccountId,
      stripeChargesEnabled: tenant.stripeChargesEnabled,
      stripePayoutsEnabled: tenant.stripePayoutsEnabled,
      modalidadesCobroB2b: normalizarModalidades(tenant.modalidadesCobroB2b),
      pedidoB2bMinimoPiezas: tenant.pedidoB2bMinimoPiezas,
      ventanaRecepcionB2b: ventanaDesdeTenant(tenant),
      portalHoraEntrega: tenant.portalHoraEntrega,
      portalHorasAgregarDia: tenant.portalHorasAgregarDia,
      portalHorasModificar: tenant.portalHorasModificar,
      portalHorizonteSemanas: tenant.portalHorizonteSemanas,
      numeroAtencion: tenant.numeroAtencion,
      estadoTienda: tenant.estadoTienda,
      publicadaAt: tenant.publicadaAt,
      cuenta: presentarCuenta(tenant, await leerConfigPlataforma(this.prisma)),
    };
  }
}
