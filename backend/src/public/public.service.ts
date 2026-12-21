import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { mensajeSeguro } from '../monitoreo/limpiar';
import { marcarReportado, reportar, reportarAviso } from '../monitoreo/monitoreo';
import { StripeService } from '../stripe/stripe.service';
import { NotificacionesQueueService } from '../notificaciones/queue/notificaciones-queue.service';
import { recalcularContadoresCliente } from '../clientes/cliente-contadores';
import { ClientesService } from '../clientes/clientes.service';
import { ReglaEventoPedidoService } from '../notificaciones-reglas/regla-evento-pedido.service';
import { tarjetaDisponible } from '../common/metodos-pago';
import {
  cargarDiasCerrados,
  diaCerrado,
  rechazoFechaCerrada,
  rechazoHoyCerrado,
} from '../common/dias-cerrados';
import {
  fechaEnMexico,
  formatoDuracion,
  isAbiertoAhora,
  validarEntregaProgramada,
  HorarioSemana,
  ReglasEntrega,
} from '../common/horario';
import { resolverFacturacion } from '../common/facturacion';
import { construirLineaEntrega } from '../common/linea-entrega';
import {
  CODIGO_EFECTIVO_NO_DISPONIBLE,
  CODIGO_SIN_METODOS_DE_PAGO,
  CODIGO_TOTAL_BAJO_MINIMO_TARJETA,
  MINIMO_TARJETA_MXN,
  MSG_EFECTIVO_NO_DISPONIBLE,
  MSG_SIN_METODOS_DE_PAGO,
  msgTotalBajoMinimoTarjeta,
} from '../common/pago-efectivo';
import { round2 } from '../common/money';
import { calcularHuellaCheckout, normalizarNombre } from '../common/huella-checkout';
import {
  CanalOrigen,
  ClienteCanal,
  EstadoPago,
  EstadoPedido,
  HoraRecogidaTipo,
  MetodoEntrega,
  MetodoPago,
  NotificacionEvento,
  Prisma,
  PromotionTipo,
  TipoOrden,
  TipoSeleccion,
  TipoStorefront,
} from '../../generated/prisma/client';
import { aRespuestaOrder, exigirDetalleB2C } from '../orders/order-respuesta';
import { CreatePublicOrderDto } from './dto/create-public-order.dto';
import {
  assertTiendaPublicada,
  tiendaNoDisponible,
} from '../common/tienda-estado';
import type { DescuentoProductoConfigDto } from '../promotions/dto/descuento-producto-config.dto';
import type { ComboConfigDto } from '../promotions/dto/combo-config.dto';

// Order.direccion* — the customer's actual delivery address, distinct from
// PuntoEnvio.direccion (the zone's own fixed address). Required only when
// metodoEntrega = DOMICILIO; null for RECOGER — same shape/pattern as
// FacturaFields above.
interface DireccionFields {
  direccionCalle: string | null;
  direccionNumero: string | null;
  direccionColonia: string | null;
  direccionReferencias: string | null;
}

const DIRECCION_VACIA: DireccionFields = {
  direccionCalle: null,
  direccionNumero: null,
  direccionColonia: null,
  direccionReferencias: null,
};

// Parte B1 — reutilización de pedidos TARJETA pendientes (ver createOrder). Ventana contada desde el
// createdAt del pedido pendiente; no es una expiración, solo decide si es elegible.
export const VENTANA_REUTILIZACION_MS = 2 * 60 * 60 * 1000;
// Espera del request que pierde el reclamo de un pedido FALLIDO sin PaymentIntent. Mutable a propósito
// (los tests lo acortan); nada fuera de las pruebas lo cambia.
export const TIEMPOS_ESPERA_PI = { intervaloMs: 250, maxMs: 3000 };
// Un pedido PENDIENTE sin PaymentIntent solo se da por abandonado (proceso muerto) pasado este tiempo.
export const PEDIDO_SIN_PI_ABANDONADO_MS = 2 * 60 * 1000;
const MSG_PAGO_NO_INICIADO = 'No pudimos iniciar el pago con tarjeta, intenta de nuevo';
const MSG_PAGO_EN_PROCESO = 'Tu pago anterior sigue procesándose';
const MSG_REINTENTA = 'Reintenta en un momento';
// Estados de un PaymentIntent cuyo clientSecret aún sirve para cobrar.
const ESTADOS_PI_REUTILIZABLES = ['requires_payment_method', 'requires_confirmation', 'requires_action'];

const includeOrder = {
  items: {
    include: { modificadores: { select: { nombreGrupo: true, nombre: true, precioAdicional: true } } },
  },
  detalleB2c: true,
} satisfies Prisma.OrderInclude;
type OrderCompleto = Prisma.OrderGetPayload<{ include: typeof includeOrder }>;
type ResultadoReutilizacion = { tipo: 'ok'; order: OrderCompleto; clientSecret: string | null } | { tipo: 'rechazado' };

// Pickup needs lead time for the kitchen — a specific pickup time can't be
// requested for right now or for a time that's already passed.
const MARGEN_MINIMO_MINUTOS = 15;

@Injectable()
export class PublicService {
  private readonly logger = new Logger(PublicService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
    private readonly notificacionesQueueService: NotificacionesQueueService,
    private readonly clientesService: ClientesService,
    private readonly reglaEventoPedidoService: ReglaEventoPedidoService,
  ) {}

  async getTenantInfo(slug: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug },
      select: {
        nombre: true,
        logoUrl: true,
        colorMarca: true,
        estadoTienda: true,
        horarioAtencion: true,
        ubicacion: true,
        facturacionModo: true,
        aceptaEfectivo: true,
        stripeAccountId: true,
        stripeChargesEnabled: true,
        aceptaTarjeta: true,
        tipoStorefront: true,
        anticipacionPickupMinutos: true,
        anticipacionDomicilioMinutos: true,
        diasMaxAgendarPickup: true,
        diasMaxAgendarDomicilio: true,
        id: true,
      },
    });
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }
    // Gimnasio: nunca entra a las rutas de comercio; su tienda vive en /public/gimnasio/:slug. Si ya está publicado, el 404
    // lo dice (`tipoStorefront`) para que el proxy y las pantallas lo manden a su tienda.
    if (tenant.tipoStorefront === TipoStorefront.GIMNASIO) {
      throw tenant.estadoTienda === 'PUBLICADA'
        ? tiendaNoDisponible(TipoStorefront.GIMNASIO)
        : tiendaNoDisponible();
    }
    // Tienda en borrador: el proxy, /tienda/[slug] y /lealtad/[slug] leen esto primero, así que todas muestran «no disponible».
    assertTiendaPublicada(tenant);

    const horario = tenant.horarioAtencion as HorarioSemana | null;
    // Días cerrados: solo menudeo (mayoreo usa la misma lista con otra regla y hotel no la usa).
    const diasCerrados =
      tenant.tipoStorefront === TipoStorefront.RETAIL_B2C
        ? await cargarDiasCerrados(this.prisma, tenant.id)
        : [];
    const diaCerradoHoy = diaCerrado(diasCerrados, fechaEnMexico());
    return {
      nombre: tenant.nombre,
      logoUrl: tenant.logoUrl,
      // null = el negocio nunca configuró su marca: la tienda se ve como siempre (Tinta y sin círculo de iniciales).
      colorMarca: tenant.colorMarca,
      tipoStorefront: tenant.tipoStorefront,
      horarioAtencion: horario,
      ubicacion: tenant.ubicacion,
      abierto: !diaCerradoHoy && isAbiertoAhora(horario),
      diaCerradoHoy,
      diasCerrados,
      // Exposed so the storefront checkout can decide, without a second
      // fetch, whether to show/require the factura fields — see
      // resolverFacturacion below for the same logic re-enforced server-side.
      facturacionModo: tenant.facturacionModo,
      // Whether metodoPago = TARJETA can be offered at checkout — mirrors the
      // same re-check createOrder does server-side (see step 3 below), so the
      // storefront never shows an option the server would 409 anyway.
      aceptaTarjeta: tarjetaDisponible(tenant),
      // Pago en efectivo («Pagar al recoger/recibir»): el negocio puede apagarlo (solo con tarjeta activa). createOrder lo
      // vuelve a exigir. minimoTarjeta: monto mínimo que Stripe deja cobrar, para avisar antes de confirmar.
      aceptaEfectivo: tenant.aceptaEfectivo,
      minimoTarjeta: MINIMO_TARJETA_MXN,
      // Reglas de entrega del negocio (ver validarEntregaProgramada): el storefront solo las usa para mostrar
      // opciones; createOrder las vuelve a exigir.
      anticipacionPickupMinutos: tenant.anticipacionPickupMinutos,
      anticipacionDomicilioMinutos: tenant.anticipacionDomicilioMinutos,
      diasMaxAgendarPickup: tenant.diasMaxAgendarPickup,
      diasMaxAgendarDomicilio: tenant.diasMaxAgendarDomicilio,
    };
  }

  async getCatalog(slug: string) {
    // Resolve the tenant from the slug first — everything below filters by
    // this resolved tenantId, never by a JWT (there isn't one on public
    // routes). Same isolation guarantee as the authenticated app, just with
    // the tenantId coming from the URL instead of the session.
    const tenant = await this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }

    const [rawCategories, promotions] = await Promise.all([
      this.prisma.category.findMany({
        where: { tenantId: tenant.id, activa: true },
        orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
        select: {
          id: true,
          nombre: true,
          products: {
            // No filtra por disponible: el storefront necesita mostrar los
            // productos agotados (badge "Sin existencia", sin botón de
            // agregar) en vez de ocultarlos por completo. La validación de
            // disponibilidad real sigue viviendo, sin cambios, en
            // createOrder más abajo — este query nunca alimenta el checkout.
            where: { tenantId: tenant.id },
            orderBy: { nombre: 'asc' },
            select: {
              id: true,
              nombre: true,
              descripcion: true,
              precio: true,
              fotoUrl: true,
              disponible: true,
              // ProductModifierGroup (join rows) filtradas por
              // modifierGroup.activo y ordenadas por `orden` — se aplanan a
              // ModifierGroup[] justo abajo, el join row en sí no le importa
              // al cliente.
              modifierGroups: {
                where: { modifierGroup: { activo: true } },
                orderBy: { orden: 'asc' },
                select: {
                  modifierGroup: {
                    select: {
                      id: true,
                      nombre: true,
                      tipoSeleccion: true,
                      obligatorio: true,
                      opciones: {
                        where: { activo: true },
                        select: { id: true, nombre: true, precioAdicional: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.promotion.findMany({
        where: { tenantId: tenant.id, activa: true },
        select: { id: true, tipo: true, config: true },
      }),
    ]);

    const categories = rawCategories.map((category) => ({
      ...category,
      products: category.products.map((product) => ({
        ...product,
        modifierGroups: product.modifierGroups.map((asignacion) => asignacion.modifierGroup),
      })),
    }));

    return { categories, promotions };
  }

  async getPuntosEnvio(slug: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }

    // Only activo=true — an inactive point isn't offered to customers at
    // all, same rationale as resolverPuntoEnvio treating it as 404 below.
    return this.prisma.puntoEnvio.findMany({
      where: { tenantId: tenant.id, activo: true },
      orderBy: { nombre: 'asc' },
      select: { id: true, nombre: true, direccion: true, pedidoMinimo: true },
    });
  }

  /**
   * Consulta pública de `estadoPago` — pensada para que el storefront (Fase
   * 2, frontend) haga polling mientras espera que el webhook de Stripe
   * confirme un pago con tarjeta. Filtra por slug+id igual que el resto de
   * este servicio (nunca por id solo) y solo expone `estadoPago` — nada del
   * resto del pedido (cliente, dirección, factura, total) — porque cualquier
   * cliente que conozca un `id` de pedido de otro tenant podría intentar
   * consultarlo aquí; el 404 por tenant equivocado es la misma protección
   * que ya usa el resto del PublicController, y el campo expuesto es
   * deliberadamente mínimo.
   */
  async getEstadoPago(slug: string, orderId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }

    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId: tenant.id, tipo: TipoOrden.B2C },
      select: { estadoPago: true },
    });
    if (!order) {
      throw new NotFoundException('Pedido no encontrado');
    }

    return { estadoPago: order.estadoPago };
  }

  async createOrder(slug: string, dto: CreatePublicOrderDto) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug },
      select: {
        id: true,
        nombre: true,
        estadoTienda: true,
        horarioAtencion: true,
        facturacionModo: true,
        aceptaEfectivo: true,
        stripeAccountId: true,
        stripeChargesEnabled: true,
        aceptaTarjeta: true,
        anticipacionPickupMinutos: true,
        anticipacionDomicilioMinutos: true,
        diasMaxAgendarPickup: true,
        diasMaxAgendarDomicilio: true,
      },
    });
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }
    // Defensa en profundidad: TenantB2cPublicGuard ya rechaza el borrador antes de llegar aquí, pero crear un pedido nunca
    // debe depender solo de que el guard esté puesto en la ruta.
    assertTiendaPublicada(tenant);

    const horario = tenant.horarioAtencion as HorarioSemana | null;

    // 0. Día cerrado (festivo): hoy no entra ningún pedido. Va antes del horario para que el cliente vea la nota, y antes de
    // cualquier cobro (sirve para efectivo, transferencia y tarjeta).
    const diasCerrados = await cargarDiasCerrados(this.prisma, tenant.id);
    const cierreHoy = diaCerrado(diasCerrados, fechaEnMexico());
    if (cierreHoy) {
      throw rechazoHoyCerrado(cierreHoy);
    }

    // 1. Cerrado en este momento: se puede pedir, pero solo para un día y hora concretos dentro del horario (nunca «lo
    // antes posible»). Se revisa aquí sin fiarse de lo que haya mostrado la tienda.
    const cerradoAhora = !isAbiertoAhora(horario);

    // 2. Fecha/hora de entrega (RECOGER y DOMICILIO comparten el mismo selector). Cada método tiene su propia
    // anticipación mínima (Tenant.anticipacionPickupMinutos / anticipacionDomicilioMinutos); con anticipación > 0 la hora
    // específica es obligatoria. Sin hora (solo DOMICILIO, clientes API viejos y sin anticipación) = LO_ANTES_POSIBLE.
    const metodoEntrega = dto.metodoEntrega ?? MetodoEntrega.RECOGER;
    const { horaRecogidaTipo, horaRecogida, fechaEntrega } = this.resolverEntrega(dto, metodoEntrega, horario, {
      anticipacionMinutos:
        metodoEntrega === MetodoEntrega.DOMICILIO ? tenant.anticipacionDomicilioMinutos : tenant.anticipacionPickupMinutos,
      diasMaxAgendar:
        metodoEntrega === MetodoEntrega.DOMICILIO ? tenant.diasMaxAgendarDomicilio : tenant.diasMaxAgendarPickup,
      margenMinutos: MARGEN_MINIMO_MINUTOS,
    }, cerradoAhora);
    const cierreFecha = fechaEntrega
      ? diaCerrado(diasCerrados, fechaEntrega)
      : null;
    if (cierreFecha) {
      throw rechazoFechaCerrada(cierreFecha);
    }

    // 3. Payment method. TARJETA requires a connected Stripe account with
    // card_payments actually active — same check exposed to the client as
    // `aceptaTarjeta` in getTenantInfo, re-enforced here since that's only a
    // UI hint. TRANSFERENCIA has no implementation at all yet.
    if (dto.metodoPago === MetodoPago.TRANSFERENCIA) {
      throw new ConflictException('Ese método de pago no está disponible todavía');
    }
    // Efectivo apagado por el negocio (Tenant.aceptaEfectivo): se rechaza aquí aunque la tienda lo oculte (el cliente pudo
    // abrir el checkout antes del cambio). El `code` deja al checkout refrescar y cambiar a tarjeta sin perder el carrito.
    const conTarjeta = tarjetaDisponible(tenant);
    if (dto.metodoPago === MetodoPago.EFECTIVO && !tenant.aceptaEfectivo) {
      throw new ConflictException(
        conTarjeta
          ? { statusCode: 409, error: 'Conflict', message: MSG_EFECTIVO_NO_DISPONIBLE, code: CODIGO_EFECTIVO_NO_DISPONIBLE }
          : { statusCode: 409, error: 'Conflict', message: MSG_SIN_METODOS_DE_PAGO, code: CODIGO_SIN_METODOS_DE_PAGO },
      );
    }
    if (dto.metodoPago === MetodoPago.TARJETA && !conTarjeta) {
      // Efectivo apagado + Stripe inactivo: no hay ningún método (el efectivo NO se reactiva solo).
      throw new ConflictException(
        tenant.aceptaEfectivo
          ? 'Este negocio no acepta pagos con tarjeta todavía'
          : { statusCode: 409, error: 'Conflict', message: MSG_SIN_METODOS_DE_PAGO, code: CODIGO_SIN_METODOS_DE_PAGO },
      );
    }

    // 4. Delivery method / punto de envío — structural checks only (existence,
    // ownership, activo). The pedidoMinimo check needs the calculated total,
    // so it happens later, right before the order is created.
    const puntoEnvio = await this.resolverPuntoEnvio(tenant.id, metodoEntrega, dto.puntoEnvioId);

    // 4b. Customer's delivery address — required only for DOMICILIO, same
    // convention as puntoEnvioId just above.
    const direccionEntrega = this.resolverDireccionEntrega(metodoEntrega, dto);

    // 5. Facturación — whether/which factura* fields are required depends on
    // Tenant.facturacionModo, resolved independently of pricing. Shared with
    // PublicPedidosB2bService.createPedido — see common/facturacion.ts.
    const factura = resolverFacturacion(tenant.facturacionModo, dto);

    // Defensive: dedupe repeated productId entries instead of trusting the
    // client sent each product at most once.
    const cantidadPorProducto = new Map<string, number>();
    for (const item of dto.items) {
      cantidadPorProducto.set(item.productId, (cantidadPorProducto.get(item.productId) ?? 0) + item.cantidad);
    }
    const productIds = [...cantidadPorProducto.keys()];

    const products = await this.prisma.product.findMany({
      where: { tenantId: tenant.id, id: { in: productIds } },
      include: { category: { select: { activa: true } } },
    });
    if (products.length !== productIds.length) {
      throw new NotFoundException('Uno o más productos no existen en este negocio');
    }
    const noDisponible = products.find((p) => !p.disponible || !p.category.activa);
    if (noDisponible) {
      throw new ConflictException(`"${noDisponible.nombre}" ya no está disponible`);
    }

    const productMap = new Map(products.map((p) => [p.id, p]));

    const activePromotions = await this.prisma.promotion.findMany({
      where: { tenantId: tenant.id, activa: true },
    });

    // remaining[productId] = units still not covered by a combo. Combos are
    // applied first (greedily; overlap between promotions is prevented at
    // the /promotions write endpoints, so no product can be claimed by two
    // promotions at once — order of application can't double-count).
    const remaining = new Map(cantidadPorProducto);
    let descuentoTotal = 0;
    const resumenDescuentos: string[] = [];

    for (const promo of activePromotions.filter((p) => p.tipo === PromotionTipo.COMBO)) {
      const config = promo.config as unknown as ComboConfigDto;
      const vecesAplica = Math.min(...config.productIds.map((id) => remaining.get(id) ?? 0));
      if (vecesAplica <= 0) continue;

      for (const id of config.productIds) {
        remaining.set(id, (remaining.get(id) ?? 0) - vecesAplica);
      }

      const precioLista = config.productIds.reduce((sum, id) => sum + Number(productMap.get(id)!.precio), 0);
      const descuentoPorSet = Math.max(0, precioLista - config.precioCombo);
      descuentoTotal += descuentoPorSet * vecesAplica;

      const nombres = config.productIds.map((id) => productMap.get(id)!.nombre).join(' + ');
      resumenDescuentos.push(`Combo ${nombres} x${vecesAplica}`);
    }

    for (const promo of activePromotions.filter((p) => p.tipo === PromotionTipo.DESCUENTO_PRODUCTO)) {
      const config = promo.config as unknown as DescuentoProductoConfigDto;
      const cantidad = remaining.get(config.productId) ?? 0;
      if (cantidad <= 0) continue;

      const product = productMap.get(config.productId)!;
      const precioUnitario = Number(product.precio);
      const descuentoUnitario =
        config.tipoDescuento === 'porcentaje' ? precioUnitario * (config.valor / 100) : Math.min(precioUnitario, config.valor);
      descuentoTotal += descuentoUnitario * cantidad;

      const etiquetaDescuento = config.tipoDescuento === 'porcentaje' ? `${config.valor}%` : `$${config.valor}`;
      resumenDescuentos.push(`${product.nombre} x${cantidad} (-${etiquetaDescuento})`);
    }

    descuentoTotal = round2(descuentoTotal);

    const subtotal = round2(
      [...cantidadPorProducto.entries()].reduce((sum, [id, cantidad]) => sum + cantidad * Number(productMap.get(id)!.precio), 0),
    );

    // Modifiers are resolved per raw cart line (dto.items, not the deduped
    // cantidadPorProducto used above) because two lines for the same product
    // can carry different modifier selections — they can't be merged into a
    // single quantity the way plain product counts can. Deliberately kept
    // out of the combo/descuento math above: modifiers are never discounted,
    // they're added in full on top of the already-discounted subtotal.
    const { modificadoresPorItem, modifiersExtraTotal } = await this.resolverModificadores(tenant.id, productIds, dto.items);

    const total = Math.max(0, round2(subtotal + modifiersExtraTotal - descuentoTotal));

    // 6. pedidoMinimo — needs the calculated total (with discounts, no
    // taxes — there are none), so it can only be checked here.
    if (puntoEnvio?.pedidoMinimo != null) {
      const minimo = Number(puntoEnvio.pedidoMinimo);
      if (total < minimo) {
        const faltante = round2(minimo - total);
        throw new ConflictException(
          `El pedido mínimo para "${puntoEnvio.nombre}" es $${minimo.toFixed(2)} — te faltan $${faltante.toFixed(2)}`,
        );
      }
    }

    // 6b. Mínimo de cobro con tarjeta (Stripe, MXN). Solo con el efectivo apagado: es la única salida del cliente y, sin este
    // aviso, el PaymentIntent fallaría y quedaría un pedido FALLIDO. Con efectivo encendido el flujo de tarjeta no cambia.
    // total = 0 (descuento total) no se cubre aquí a propósito: se comporta como siempre (ver docs/pedidos-b2c.md).
    if (dto.metodoPago === MetodoPago.TARJETA && !tenant.aceptaEfectivo && total > 0 && total < MINIMO_TARJETA_MXN) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: msgTotalBajoMinimoTarjeta(),
        code: CODIGO_TOTAL_BAJO_MINIMO_TARJETA,
        minimo: MINIMO_TARJETA_MXN,
      });
    }

    const notasDescuento = resumenDescuentos.length > 0 ? resumenDescuentos.join('; ') : null;

    // Parte B1: huella del intento (solo TARJETA), sobre valores ya resueltos — ver common/huella-checkout.ts.
    const huella =
      dto.metodoPago === MetodoPago.TARJETA
        ? calcularHuellaCheckout({
            tenantId: tenant.id,
            clienteTelefono: dto.clienteTelefono,
            clienteNombre: dto.clienteNombre,
            clienteCorreo: dto.clienteCorreo,
            items: dto.items.map((i) => ({
              productId: i.productId,
              cantidad: i.cantidad,
              modifierOptionIds: i.modifierOptionIds,
              nota: i.nota,
            })),
            metodoEntrega,
            puntoEnvioId: puntoEnvio?.id,
            direccion: direccionEntrega,
            notas: dto.notas,
            factura,
            total,
          })
        : null;

    const crearNuevo = async (tx: Prisma.TransactionClient) => {
      const folio = await this.nextFolio(tx, tenant.id);

      // Se resuelve antes de crear el Order — clienteId es una FK requerida
      // desde Módulo 2, así que el Cliente tiene que existir primero (a
      // diferencia de Módulo 1 Etapa 1, donde esto corría después solo para
      // mantener Cliente al día, sin nada que enlazar de vuelta).
      const cliente = await this.clientesService.sincronizarDesdePedido(tx, {
        tenantId: tenant.id,
        canal: ClienteCanal.B2C,
        telefono: dto.clienteTelefono,
        nombre: dto.clienteNombre,
        correo: dto.clienteCorreo,
        fechaPedido: new Date(),
      });

      const nuevoOrder = await tx.order.create({
        data: {
          tenantId: tenant.id,
          clienteId: cliente.id,
          folio,
          clienteNombre: dto.clienteNombre,
          clienteTelefono: dto.clienteTelefono,
          clienteCorreo: dto.clienteCorreo,
          notas: dto.notas,
          metodoPago: dto.metodoPago,
          // EFECTIVO/TRANSFERENCIA are settled in person — nothing for this
          // system to track, so they're born PAGADO. TARJETA starts
          // PENDIENTE and is flipped by the Stripe webhook once the
          // PaymentIntent created just below actually resolves.
          estadoPago: dto.metodoPago === MetodoPago.TARJETA ? EstadoPago.PENDIENTE : EstadoPago.PAGADO,
          ...factura,
          huellaCheckout: huella,
          estadoPedido: EstadoPedido.PENDIENTE_CONFIRMACION,
          canalOrigen: CanalOrigen.WEB,
          tipo: TipoOrden.B2C,
          descuentoTotal,
          total,
          // Etapa 1: lo exclusivo de B2C vive en DetalleB2C, creado en la MISMA
          // transacción que la orden (nested create con tenantId explícito: la
          // extensión de tenant no lo inyecta en escrituras anidadas, y aquí ni
          // siquiera se usa TenantPrismaService). Desde la Etapa 1b-a es la ÚNICA
          // escritura de estos campos: las columnas viejas de Order ya no se escriben
          // (siguen en el esquema, deprecadas, hasta la 1b-b).
          detalleB2c: {
            create: {
              tenantId: tenant.id,
              horaRecogidaTipo,
              horaRecogida,
              fechaEntrega,
              metodoEntrega,
              puntoEnvioId: puntoEnvio?.id,
              ...direccionEntrega,
              notasDescuento: notasDescuento ?? undefined,
            },
          },
          items: {
            // One OrderItem per raw cart line (not per distinct product) —
            // see the comment above modifiersExtraTotal for why lines can't
            // be merged once modifiers are involved.
            create: dto.items.map((item, index) => {
              const product = productMap.get(item.productId)!;
              const modificadores = modificadoresPorItem[index];
              return {
                tenantId: tenant.id,
                productId: item.productId,
                nombreProducto: product.nombre,
                precioUnitario: product.precio,
                cantidad: item.cantidad,
                nota: item.nota ?? null,
                modificadores:
                  modificadores.length > 0
                    ? {
                        create: modificadores.map((m) => ({
                          tenantId: tenant.id,
                          modifierOptionId: m.modifierOptionId,
                          nombreGrupo: m.nombreGrupo,
                          nombre: m.nombre,
                          precioAdicional: m.precioAdicional,
                        })),
                      }
                    : undefined,
              };
            }),
          },
        },
        include: {
          items: {
            include: {
              modificadores: { select: { nombreGrupo: true, nombre: true, precioAdicional: true } },
            },
          },
          detalleB2c: true,
        },
      });

      // EFECTIVO/TRANSFERENCIA nacen PAGADO: este pedido cuenta ya. Un TARJETA nace
      // PENDIENTE y solo cuenta cuando el webhook lo pasa a PAGADO (ver
      // StripeWebhookController) — el Cliente ya existe, con sus contadores intactos.
      if (nuevoOrder.estadoPago === EstadoPago.PAGADO) {
        await recalcularContadoresCliente(tx, cliente.id);
      }

      return nuevoOrder;
    };

    if (dto.metodoPago === MetodoPago.TARJETA) {
      return this.crearOReutilizarTarjeta({
        tenant,
        slug,
        huella: huella!,
        total,
        horaRecogidaTipo,
        horaRecogida,
        fechaEntrega,
        crearNuevo,
      });
    }

    const order = await this.prisma.$transaction(crearNuevo);

    // EFECTIVO/TRANSFERENCIA: estadoPago ya nació PAGADO/lo que corresponda
    // en la transacción de arriba y no cambia después — encolar aquí mismo.
    void this.encolarPedidoRecibido(tenant.id, tenant.nombre, order);
    this.dispararReglasPedidoCreado(order);

    return aRespuestaOrder(order);
  }

  /**
   * TARJETA (Parte B1): un solo pedido por intento de compra. Todo corre DESPUÉS de las validaciones de
   * createOrder (negocio abierto, hora, método de pago, mínimo de envío, precios), así que un pedido solo se
   * reutiliza si el envío actual sigue siendo válido.
   *
   *  1. Bajo un candado por (tenant, huella) —tomado ANTES del candado del folio, siempre en ese orden— se busca
   *     el pedido más reciente con esa huella dentro de la ventana de 2 h. Si no es elegible (o no existe) se crea
   *     uno nuevo en la misma transacción.
   *  2. Un candidato PENDIENTE/FALLIDO se valida contra Stripe FUERA de la transacción (no se sostiene un candado
   *     durante una llamada de red). Si Stripe lo rechaza (cancelado, monto o destino distinto) se vuelve a
   *     entrar a la transacción: bajo el candado se busca otra vez el más reciente — si ya es otro, otro request
   *     lo reemplazó y se reutiliza ese; si sigue siendo el rechazado, se crea el nuevo.
   *  3. El PaymentIntent se crea fuera de la transacción con llave de idempotencia (`pi-<orderId>`), así dos
   *     requests concurrentes sobre el mismo pedido obtienen el mismo PaymentIntent.
   *
   * "Pedido recibido" (audiencia NEGOCIO) NO se encola aquí: para TARJETA lo dispara el webhook al confirmarse el
   * pago (`payment_intent.succeeded`, ver StripeWebhookController). Reutilizar no toca folio, Cliente ni
   * contadores: el pedido no está pagado, la regla de la Parte A queda intacta.
   */
  private async crearOReutilizarTarjeta(ctx: {
    tenant: { id: string; stripeAccountId: string | null };
    slug: string;
    huella: string;
    total: number;
    horaRecogidaTipo: HoraRecogidaTipo;
    horaRecogida: string | null;
    fechaEntrega: string | null;
    crearNuevo: (tx: Prisma.TransactionClient) => Promise<OrderCompleto>;
  }) {
    const { tenant, slug, huella, total } = ctx;
    const MAX_CANDIDATOS = 3;
    let rechazadoId: string | null = null;

    for (let intento = 0; ; intento++) {
      const paso = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${tenant.id}:${huella}`}))`;
        const candidato = await tx.order.findFirst({
          where: {
            tenantId: tenant.id,
            huellaCheckout: huella,
            metodoPago: MetodoPago.TARJETA,
            createdAt: { gte: new Date(Date.now() - VENTANA_REUTILIZACION_MS) },
          },
          orderBy: { createdAt: 'desc' },
          include: includeOrder,
        });
        if (candidato && candidato.id !== rechazadoId && intento < MAX_CANDIDATOS) {
          if (candidato.estadoPago === EstadoPago.PROCESANDO) return { tipo: 'procesando' as const };
          if (candidato.estadoPago === EstadoPago.PENDIENTE || candidato.estadoPago === EstadoPago.FALLIDO) {
            return { tipo: 'candidato' as const, order: candidato };
          }
          // PAGADO / REEMBOLSADO: el intento anterior ya terminó, esto es una compra nueva.
        }
        return { tipo: 'nuevo' as const, order: await ctx.crearNuevo(tx) };
      });

      if (paso.tipo === 'procesando') {
        throw new ConflictException(MSG_PAGO_EN_PROCESO);
      }

      if (paso.tipo === 'nuevo') {
        // Destination charge (transfer_data.destination = cuenta conectada del negocio, sin
        // application_fee_amount): Aelika cobra 0% por pedido (solo suscripción) y ya paga las comisiones de
        // Stripe según `defaults.responsibilities` (ver TenantService.createOrContinueStripeAccount).
        const pi = await this.crearPaymentIntent(paso.order, tenant, slug, `pi-${paso.order.id}`);
        await this.cancelarIntentosHuerfanos(tenant.id, paso.order);
        const orderConPago = await this.recargarOrder(paso.order.id);
        return { ...aRespuestaOrder(orderConPago), clientSecret: pi.client_secret };
      }

      const resultado = await this.reutilizarCandidato(paso.order, ctx);
      if (resultado.tipo === 'rechazado') {
        rechazadoId = paso.order.id;
        continue;
      }
      return { ...aRespuestaOrder(resultado.order), clientSecret: resultado.clientSecret };
    }
  }

  private async recargarOrder(id: string): Promise<OrderCompleto> {
    return this.prisma.order.findUniqueOrThrow({ where: { id }, include: includeOrder });
  }

  /**
   * Crea el PaymentIntent y guarda su id. Si Stripe falla, el pedido queda FALLIDO sin PaymentIntent (no se
   * pierde, mismo principio de "nunca perder una acción real del cliente") y el cliente recibe 503, no 500.
   */
  private async crearPaymentIntent(
    order: { id: string; total: Prisma.Decimal; folio: string },
    tenant: { id: string; stripeAccountId: string | null },
    slug: string,
    idempotencyKey: string,
  ) {
    try {
      const pi = await this.stripeService.client.paymentIntents.create(
        {
          amount: Math.round(Number(order.total) * 100),
          currency: 'mxn',
          transfer_data: { destination: tenant.stripeAccountId! },
          automatic_payment_methods: { enabled: true },
          metadata: { orderId: order.id, tenantId: tenant.id, slug, folio: order.folio },
        },
        { idempotencyKey },
      );
      await this.prisma.order.update({ where: { id: order.id }, data: { stripePaymentIntentId: pi.id } });
      return pi;
    } catch (err) {
      this.logger.error(`No se pudo crear el PaymentIntent del pedido ${order.id}: ${mensajeSeguro(err)}`);
      reportar(err, { paso: 'iniciar_pago', clave: 'crear PaymentIntent', negocio: slug, pedidoId: order.id });
      try {
        // Solo si sigue pendiente y sin PaymentIntent: nunca pisar un PAGADO/PaymentIntent ya guardado
        // por otro request concurrente con la misma llave.
        await this.prisma.order.updateMany({
          where: { id: order.id, estadoPago: EstadoPago.PENDIENTE, stripePaymentIntentId: null },
          data: { estadoPago: EstadoPago.FALLIDO },
        });
      } catch (e) {
        this.logger.error(`Tampoco se pudo marcar FALLIDO el pedido ${order.id}: ${(e as Error)?.message}`);
      }
      throw marcarReportado(new ServiceUnavailableException(MSG_PAGO_NO_INICIADO));
    }
  }

  /** Decide si un pedido pendiente con la misma huella puede reutilizarse y devuelve su clientSecret vigente. */
  private async reutilizarCandidato(
    cand: OrderCompleto,
    ctx: {
      tenant: { id: string; stripeAccountId: string | null };
      slug: string;
      total: number;
      horaRecogidaTipo: HoraRecogidaTipo;
      horaRecogida: string | null;
      fechaEntrega: string | null;
    },
  ): Promise<ResultadoReutilizacion> {
    const { tenant, slug } = ctx;
    let piId = cand.stripePaymentIntentId;
    let recienCreado: { id: string; client_secret: string | null } | null = null;

    if (!piId) {
      if (cand.estadoPago === EstadoPago.FALLIDO) {
        // FALLIDO sin PaymentIntent: solo quien gana el reclamo atómico llama a Stripe. Llave con uuid para que
        // Stripe no repita el error guardado de la llave original.
        const reclamo = await this.prisma.order.updateMany({
          where: { id: cand.id, estadoPago: EstadoPago.FALLIDO, stripePaymentIntentId: null },
          data: { estadoPago: EstadoPago.PENDIENTE },
        });
        if (reclamo.count === 1) {
          recienCreado = await this.crearPaymentIntent(cand, tenant, slug, `pi-${cand.id}-${randomUUID()}`);
        } else {
          piId = await this.esperarPaymentIntent(cand.id);
          if (!piId) throw new ConflictException(MSG_REINTENTA);
        }
      } else {
        // PENDIENTE sin PaymentIntent: otro request lo está creando en este momento (el creador original, con
        // `pi-<orderId>`, o el ganador de un reclamo, con llave propia) o el proceso murió antes de crearlo.
        // Crear aquí de inmediato podría generar un SEGUNDO PaymentIntent (llaves distintas), así que primero se
        // espera; solo si no aparece a tiempo y el pedido sigue pendiente se crea con la llave `pi-<orderId>`
        // (que también recupera un PaymentIntent ya creado por una ejecución que murió antes de guardarlo).
        // "No está en vuelo" = sin tocarse hace más de PEDIDO_SIN_PI_ABANDONADO_MS: un PaymentIntent creado
        // fuera de ese pedido y nunca guardado dejaría un cobro sin pedido, peor que un 409 temporal.
        piId = await this.esperarPaymentIntent(cand.id);
        if (!piId) {
          const fila = await this.prisma.order.findUnique({
            where: { id: cand.id },
            select: { estadoPago: true, stripePaymentIntentId: true, updatedAt: true },
          });
          if (fila?.stripePaymentIntentId) {
            piId = fila.stripePaymentIntentId;
          } else if (
            fila?.estadoPago === EstadoPago.PENDIENTE &&
            Date.now() - fila.updatedAt.getTime() > PEDIDO_SIN_PI_ABANDONADO_MS
          ) {
            recienCreado = await this.crearPaymentIntent(cand, tenant, slug, `pi-${cand.id}`);
          } else {
            throw new ConflictException(MSG_REINTENTA);
          }
        }
      }
    }

    let clientSecret: string | null;
    if (recienCreado) {
      clientSecret = recienCreado.client_secret;
    } else {
      let pi;
      try {
        pi = await this.stripeService.client.paymentIntents.retrieve(piId!);
      } catch (err) {
        if ((err as { code?: string })?.code === 'resource_missing') return { tipo: 'rechazado' };
        this.logger.error(`No se pudo recuperar el PaymentIntent ${piId}: ${mensajeSeguro(err)}`);
        reportar(err, { paso: 'iniciar_pago', clave: 'recuperar PaymentIntent', negocio: slug, pedidoId: cand.id });
        throw marcarReportado(new ServiceUnavailableException(MSG_PAGO_NO_INICIADO));
      }
      if (pi.status === 'processing' || pi.status === 'succeeded') {
        throw new ConflictException(MSG_PAGO_EN_PROCESO);
      }
      const destino = pi.transfer_data?.destination;
      const destinoId = typeof destino === 'string' ? destino : (destino?.id ?? null);
      const sirve =
        ESTADOS_PI_REUTILIZABLES.includes(pi.status) &&
        pi.amount === Math.round(ctx.total * 100) &&
        destinoId === tenant.stripeAccountId;
      if (!sirve) return { tipo: 'rechazado' };
      clientSecret = pi.client_secret;
    }

    // La hora del último envío prevalece. Se lee y se escribe SOLO en el DetalleB2C (Etapa 1b-a): las columnas
    // viejas de Order ya no se tocan.
    const detalle = exigirDetalleB2C(cand).detalleB2c;
    if (
      detalle.horaRecogida !== ctx.horaRecogida ||
      detalle.horaRecogidaTipo !== ctx.horaRecogidaTipo ||
      detalle.fechaEntrega !== ctx.fechaEntrega
    ) {
      await this.prisma.detalleB2C.update({
        where: { orderId: cand.id },
        data: {
          horaRecogidaTipo: ctx.horaRecogidaTipo,
          horaRecogida: ctx.horaRecogida,
          fechaEntrega: ctx.fechaEntrega,
        },
      });
    }
    return { tipo: 'ok', order: await this.recargarOrder(cand.id), clientSecret };
  }

  /** Espera (polling) a que el request ganador guarde el PaymentIntent del pedido. null si no aparece a tiempo. */
  private async esperarPaymentIntent(orderId: string): Promise<string | null> {
    // Se cuenta por iteraciones, no con Date.now(): el reloj de la aplicación se falsea en los tests.
    const intentos = Math.max(1, Math.ceil(TIEMPOS_ESPERA_PI.maxMs / TIEMPOS_ESPERA_PI.intervaloMs));
    for (let i = 0; ; i++) {
      const fila = await this.prisma.order.findUnique({ where: { id: orderId }, select: { stripePaymentIntentId: true } });
      if (fila?.stripePaymentIntentId) return fila.stripePaymentIntentId;
      if (i >= intentos) return null;
      await new Promise((resolve) => setTimeout(resolve, TIEMPOS_ESPERA_PI.intervaloMs));
    }
  }

  /**
   * Best-effort: al crear un pedido nuevo, cancela en Stripe el cobro de los pedidos pendientes del mismo Cliente
   * (mismo teléfono normalizado) Y mismo nombre normalizado dentro de la ventana. El nombre se exige porque el
   * teléfono no está autenticado: sin él, cualquiera con el teléfono ajeno podría cancelar el cobro de otra
   * persona. Solo se cancela el cobro, no el pedido (queda PENDIENTE). Cualquier error se ignora (ya pagado,
   * ya cancelado...); el webhook ignora `payment_intent.canceled`.
   */
  private async cancelarIntentosHuerfanos(tenantId: string, nuevo: { id: string; clienteId: string; clienteNombre: string }) {
    try {
      const huerfanos = await this.prisma.order.findMany({
        where: {
          tenantId,
          clienteId: nuevo.clienteId,
          id: { not: nuevo.id },
          metodoPago: MetodoPago.TARJETA,
          estadoPago: { in: [EstadoPago.PENDIENTE, EstadoPago.FALLIDO] },
          stripePaymentIntentId: { not: null },
          createdAt: { gte: new Date(Date.now() - VENTANA_REUTILIZACION_MS) },
        },
        select: { id: true, clienteNombre: true, stripePaymentIntentId: true },
      });
      const nombre = normalizarNombre(nuevo.clienteNombre);
      for (const h of huerfanos) {
        if (normalizarNombre(h.clienteNombre) !== nombre) continue;
        try {
          await this.stripeService.client.paymentIntents.cancel(h.stripePaymentIntentId!);
        } catch (err) {
          this.logger.warn(`No se canceló el PaymentIntent ${h.stripePaymentIntentId} del pedido ${h.id}: ${(err as Error)?.message}`);
        }
      }
    } catch (err) {
      this.logger.warn(`No se pudieron revisar los cobros huérfanos de ${nuevo.id}: ${(err as Error)?.message}`);
    }
  }

  /**
   * "Pedido recibido" (audiencia NEGOCIO). Best-effort a propósito (ver
   * NotificacionesQueueService.encolarSeguro): jamás debe bloquear ni tumbar
   * la creación del pedido si Redis está caído — por eso el caller nunca le
   * hace `await`, solo la dispara (con `void`). Es async solo para poder
   * resolver la categoría de cada línea antes de armar el texto (ver
   * resolverCategoriasPorProducto) — esa resolución también está protegida
   * con su propio try/catch, así que un fallo ahí tampoco puede propagarse
   * como una promesa rechazada sin manejar.
   *
   * Para EFECTIVO/TRANSFERENCIA se llama al crear el pedido (línea de arriba
   * en createOrder). Para TARJETA se llama desde
   * `notificarPedidoRecibidoTrasPago`, disparado por
   * StripeWebhookController solo cuando el pago ya se confirmó — nunca al
   * crear el pedido.
   */
  private async encolarPedidoRecibido(
    tenantId: string,
    tenantNombre: string,
    order: Prisma.OrderGetPayload<{ include: { items: { include: { modificadores: true } }; detalleB2c: true } }>,
  ): Promise<void> {
    const productIds = order.items.map((item) => item.productId).filter((id): id is string => id !== null);
    const categoriaPorProducto = await this.resolverCategoriasPorProducto(productIds);
    const puntoEnvioNombre = await this.resolverNombrePuntoEnvio(order.detalleB2c?.puntoEnvioId);

    // Fire-and-forget: ningún fallo al armar el recibo debe convertirse en un rechazo sin manejar ni afectar
    // al pedido. Una orden sin DetalleB2C (inconsistencia; ya registrada por exigirDetalleB2C) no genera recibo.
    let texto: string;
    try {
      texto = this.construirReciboPedidoRecibido(tenantNombre, order, categoriaPorProducto, puntoEnvioNombre);
    } catch (err) {
      this.logger.error(`No se pudo armar el recibo de Telegram del pedido ${order.id}: ${mensajeSeguro(err)}`);
      reportarAviso('no se pudo armar el recibo de pedido recibido', { negocio: tenantId, pedidoId: order.id, detalle: err });
      return;
    }

    // Solo puede pasar con tarjeta: el pago se inició antes de que el negocio cerrara esa fecha y se confirmó después. El pedido
    // y el cobro se conservan; el negocio se entera aquí.
    const aviso = await this.avisoDiaCerrado(tenantId, order);
    if (aviso) {
      const [titulo, ...resto] = texto.split('\n');
      texto = [titulo, aviso, ...resto].join('\n');
    }

    void this.notificacionesQueueService.encolarSeguro({
      tenantId,
      evento: NotificacionEvento.PEDIDO_RECIBIDO,
      mensaje: {
        asunto: `Nuevo pedido #${order.folio}`,
        texto,
      },
    });
  }

  /** Línea de advertencia si el pedido quedó agendado para un día cerrado; null si no (o si no se pudo consultar). */
  private async avisoDiaCerrado(
    tenantId: string,
    order: {
      createdAt: Date;
      detalleB2c: { fechaEntrega: string | null } | null;
    },
  ): Promise<string | null> {
    try {
      const fecha =
        order.detalleB2c?.fechaEntrega ?? fechaEnMexico(order.createdAt);
      // Desde que se creó el pedido: la fecha puede ya haber pasado cuando llega la confirmación del pago.
      const dia = diaCerrado(
        await cargarDiasCerrados(this.prisma, tenantId, order.createdAt),
        fecha,
      );
      return dia
        ? `⚠️ OJO: agendado para un día cerrado${dia.nota ? ` (${dia.nota})` : ''}. Contacta al cliente.`
        : null;
    } catch (err) {
      this.logger.error(
        `No se pudo revisar si el pedido cae en un día cerrado: ${mensajeSeguro(err)}`,
      );
      return null;
    }
  }

  /**
   * Categoría de cada producto, resuelta EN VIVO desde el catálogo actual al
   * momento de notificar — a propósito, no un snapshot en OrderItem (ver
   * CLAUDE.md/auditoría: la categoría de un producto puede cambiar, y un
   * pedido no necesita fijar ese dato histórico). Si un producto de la
   * línea fue borrado después de crear el pedido, simplemente no aparece en
   * el mapa devuelto — construirReciboPedidoRecibido omite la categoría en
   * ese caso en vez de fallar. Envuelto en try/catch para preservar el
   * principio "una notificación nunca debe fallar" (ver encolarSeguro): si
   * la consulta a la base de datos falla por algún motivo, el pedido se
   * sigue notificando, solo que sin categorías.
   */
  private async resolverCategoriasPorProducto(productIds: string[]): Promise<Map<string, string>> {
    const idsUnicos = [...new Set(productIds)];
    if (idsUnicos.length === 0) {
      return new Map();
    }

    try {
      const productos = await this.prisma.product.findMany({
        where: { id: { in: idsUnicos } },
        select: { id: true, category: { select: { nombre: true } } },
      });
      return new Map(productos.map((producto) => [producto.id, producto.category.nombre]));
    } catch (error: any) {
      this.logger.error(
        `No se pudieron resolver categorías para la notificación de pedido recibido: ${error?.message ?? error}`,
      );
      return new Map();
    }
  }

  /**
   * Nombre actual del punto de envío (solo DOMICILIO). Best-effort como las categorías: si la consulta falla o el
   * punto ya no existe, el recibo omite esa línea en vez de fallar.
   */
  private async resolverNombrePuntoEnvio(puntoEnvioId: string | null | undefined): Promise<string | undefined> {
    if (!puntoEnvioId) return undefined;
    try {
      const punto = await this.prisma.puntoEnvio.findUnique({ where: { id: puntoEnvioId }, select: { nombre: true } });
      return punto?.nombre;
    } catch (error: any) {
      this.logger.error(`No se pudo resolver el punto de envío para la notificación de pedido recibido: ${error?.message ?? error}`);
      return undefined;
    }
  }

  /**
   * Dispara "Pedido recibido" para un pedido TARJETA cuyo pago el webhook de
   * Stripe acaba de confirmar como exitoso — ver
   * StripeWebhookController.handleClassicEvent, el único caller. La
   * idempotencia (no duplicar si Stripe reenvía el mismo evento) es
   * responsabilidad del caller: solo debe invocar este método cuando su
   * propio `updateMany` de estadoPago realmente transicionó a PAGADO, nunca
   * en una entrega duplicada del webhook.
   */
  async notificarPedidoRecibidoTrasPago(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        tenant: { select: { nombre: true } },
        items: { include: { modificadores: { select: { nombreGrupo: true, nombre: true, precioAdicional: true } } } },
        detalleB2c: true,
      },
    });
    if (!order) {
      return;
    }
    await this.encolarPedidoRecibido(order.tenantId, order.tenant.nombre, order);
    this.dispararReglasPedidoCreado(order);
  }

  /**
   * Reglas EVENTO_PEDIDO con estatus «Pendiente de confirmación» (mensaje al cliente cuando entra su pedido). Se llama en
   * los mismos dos momentos que "Pedido recibido": al crear un pedido en efectivo, o cuando el webhook confirma el pago
   * con tarjeta (nunca por un pago pendiente o fallido). No se espera ni puede tumbar el pedido.
   */
  private dispararReglasPedidoCreado(
    order: Prisma.OrderGetPayload<{ include: { items: true; detalleB2c: true } }>,
  ): void {
    const detalle = order.detalleB2c;
    // Sin DetalleB2C (inconsistencia) no hay datos de entrega; ya lo registra el recibo.
    if (!detalle) return;

    void this.reglaEventoPedidoService.dispararSeguro({
      tenantId: order.tenantId,
      origen: 'ORDER',
      estatus: EstadoPedido.PENDIENTE_CONFIRMACION,
      clienteId: order.clienteId,
      contexto: {
        origen: 'ORDER',
        folio: order.folio,
        total: order.total,
        estatus: order.estadoPedido,
        createdAt: order.createdAt,
        items: order.items.map((item) => ({ nombreProducto: item.nombreProducto, cantidad: item.cantidad })),
        metodoEntrega: detalle.metodoEntrega,
        direccionCalle: detalle.direccionCalle,
        direccionNumero: detalle.direccionNumero,
        direccionColonia: detalle.direccionColonia,
        horaRecogidaTipo: detalle.horaRecogidaTipo,
        horaRecogida: detalle.horaRecogida,
        fechaEntrega: detalle.fechaEntrega,
        // metodoPago es nullable solo por B2B; estas órdenes son B2C.
        metodoPago: order.metodoPago ?? MetodoPago.EFECTIVO,
      },
    });
  }

  /**
   * Indicador de cobro para "Pedido recibido" — combina metodoPago +
   * estadoPago a propósito, nunca estadoPago solo: un EFECTIVO nace
   * `estadoPago = PAGADO` por diseño del sistema (nada que rastrear), pero
   * eso NO significa que el dinero ya se cobró — el cobro real ocurre al
   * entregar/recoger. Mostrar "PAGADO" ahí sería engañoso para quien lee la
   * notificación y decide si puede surtir el pedido con confianza.
   *
   * Un ícono distinto por caso (✅/⏳/❌/↩️/🕓) para que el estado se lea de
   * un vistazo sin depender del texto. TRANSFERENCIA no tiene flujo real
   * implementado (deshabilitado en el checkout) — se trata igual que
   * EFECTIVO por seguridad si llegara a aparecer, no debería ocurrir hoy.
   */
  private construirIndicadorPago(order: { metodoPago: MetodoPago | null; estadoPago: EstadoPago }): string {
    if (order.metodoPago === MetodoPago.TARJETA) {
      switch (order.estadoPago) {
        case EstadoPago.PAGADO:
          return '✅ PAGADO CON TARJETA';
        case EstadoPago.FALLIDO:
          return '❌ PAGO CON TARJETA FALLÓ — no se cobró';
        case EstadoPago.REEMBOLSADO:
          return '↩️ REEMBOLSADO';
        case EstadoPago.PENDIENTE:
        default:
          return '⏳ PAGO CON TARJETA EN PROCESO — aún sin confirmar';
      }
    }

    return '🕓 PENDIENTE DE COBRO — se cobra al entregar/recoger';
  }

  /**
   * Texto del mensaje de Telegram para "Pedido recibido" — recibo detallado:
   * folio + indicador de cobro (lo primero, antes que cualquier otro dato —
   * es la señal operativa más urgente para quien recibe la notificación),
   * cliente/teléfono, línea de entrega (método + día + hora, "lo antes posible"
   * si no hay hora; en DOMICILIO además punto de envío y dirección), cada línea
   * con sus modificadores como "Grupo: Opción", y el total real del pedido.
   *
   * El subtotal de cada línea es (precioUnitario + suma de precioAdicional
   * de sus modificadores) × cantidad — mismo criterio que usa el cálculo real
   * de Order.total para el subtotal + modifiersExtraTotal (ver createOrder).
   * Si el pedido tiene descuentoTotal > 0 (combo o descuento por producto),
   * se agrega una línea "Descuento: -$X" entre las líneas de producto y el
   * TOTAL — el descuento se aplica de forma global (combos no corresponden
   * 1:1 a una línea), así que no se reparte por línea, solo se muestra el
   * monto total descontado. Con esa línea, suma de subtotales de línea menos
   * el descuento sí cuadra con el TOTAL.
   *
   * `categoriaPorProducto` (ver resolverCategoriasPorProducto) trae, cuando
   * está disponible, la categoría actual del producto de cada línea — se
   * muestra entre paréntesis junto al nombre para distinguir productos con
   * el mismo nombre en categorías distintas (ej. "Latte" de Fríos vs. de
   * Calientes). Si la línea no tiene productId (nunca lo tuvo o se puso en
   * null por el borrado del producto, ver OrderItem.productId) o el
   * producto ya no está en el mapa, la línea simplemente no muestra
   * categoría — nunca se trata como error.
   */
  private construirReciboPedidoRecibido(
    tenantNombre: string,
    order: Prisma.OrderGetPayload<{ include: { items: { include: { modificadores: true } }; detalleB2c: true } }>,
    categoriaPorProducto: Map<string, string>,
    puntoEnvioNombre?: string,
    ahora: Date = new Date(),
  ): string {
    // Entrega: del DetalleB2C vía aRespuestaOrder (sin detalle lanza; encolarPedidoRecibido lo captura y no tumba el pedido).
    const entrega = exigirDetalleB2C(order).detalleB2c;
    const lineas: string[] = [
      `NUEVO PEDIDO #${order.folio} - ${tenantNombre}`,
      this.construirIndicadorPago({ metodoPago: order.metodoPago, estadoPago: order.estadoPago }),
      '------------------------------',
      `Cliente: ${order.clienteNombre}`,
      `Telefono: ${order.clienteTelefono}`,
    ];

    // Método, día y hora (HOY/MAÑANA contra `ahora`, en hora de CDMX). Siempre se imprime, también en "lo antes posible".
    lineas.push(
      construirLineaEntrega(
        {
          metodoEntrega: entrega.metodoEntrega,
          horaRecogidaTipo: entrega.horaRecogidaTipo,
          horaRecogida: entrega.horaRecogida,
          fechaEntrega: entrega.fechaEntrega,
          createdAt: order.createdAt,
        },
        ahora,
      ),
    );
    if (entrega.metodoEntrega === MetodoEntrega.DOMICILIO) {
      if (puntoEnvioNombre) lineas.push(`Punto de envío: ${puntoEnvioNombre}`);
      const direccion = [
        entrega.direccionCalle && entrega.direccionNumero ? `${entrega.direccionCalle} ${entrega.direccionNumero}` : entrega.direccionCalle,
        entrega.direccionColonia,
      ].filter((parte): parte is string => !!parte && parte.trim() !== '');
      if (direccion.length > 0) lineas.push(`Dirección: ${direccion.join(', ')}`);
      if (entrega.direccionReferencias?.trim()) lineas.push(`Referencias: ${entrega.direccionReferencias.trim()}`);
    }

    lineas.push('');

    order.items.forEach((item, index) => {
      const extraPorUnidad = item.modificadores.reduce((sum, m) => sum + Number(m.precioAdicional), 0);
      // "c/u" incluye los extras de los modificadores: cantidad × c/u = importe de la línea (solo presentación).
      const precioConExtras = round2(Number(item.precioUnitario) + extraPorUnidad);
      const subtotalLinea = round2(precioConExtras * item.cantidad);

      const categoria = item.productId ? categoriaPorProducto.get(item.productId) : undefined;
      const nombreConCategoria = categoria ? `${item.nombreProducto} (${categoria})` : item.nombreProducto;

      lineas.push(
        `${item.cantidad}x ${nombreConCategoria} - $${precioConExtras.toFixed(2)} c/u = $${subtotalLinea.toFixed(2)}`,
      );
      for (const modificador of item.modificadores) {
        lineas.push(`   ${modificador.nombreGrupo}: ${modificador.nombre}`);
      }
      // Nota por producto, debajo de la línea y de sus modificadores. Texto literal (la nota ya viene normalizada: una línea).
      if (item.nota) {
        lineas.push(`   ↳ ${item.nota}`);
      }

      if (index < order.items.length - 1) {
        lineas.push('');
      }
    });

    lineas.push('');
    if (Number(order.descuentoTotal) > 0) {
      lineas.push(`Descuento: -$${Number(order.descuentoTotal).toFixed(2)}`);
    }
    // Nota libre del cliente, tal cual la escribió (texto plano, sin parse_mode: nada que escapar). Vacía o solo espacios no deja etiqueta.
    if (order.notas && order.notas.trim() !== '') {
      if (Number(order.descuentoTotal) > 0) lineas.push('');
      lineas.push('Notas:', order.notas);
    }
    lineas.push('------------------------------', `TOTAL: $${Number(order.total).toFixed(2)} MXN`, '', `Recibido: ${this.formatearFechaRecibo(order.createdAt)}`);

    return lineas.join('\n');
  }

  // DD/MM/YYYY HH:mm en la zona horaria de los pilotos (ver TIMEZONE en
  // common/horario.ts) — vía Intl/tzdata, nunca aritmética manual de offset.
  private formatearFechaRecibo(fecha: Date): string {
    const formatter = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const partes = formatter.formatToParts(fecha);
    const get = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '';
    return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
  }

  /**
   * Resuelve cuándo se entrega el pedido. HORA_ESPECIFICA exige `horaRecogida` y valida (día, hora, anticipación) con
   * `validarEntregaProgramada`. LO_ANTES_POSIBLE guarda null y solo se acepta si el método no tiene anticipación
   * mínima; en RECOGER el tipo es obligatorio, en DOMICILIO se asume LO_ANTES_POSIBLE si no viene.
   */
  private resolverEntrega(
    dto: CreatePublicOrderDto,
    metodoEntrega: MetodoEntrega,
    horario: HorarioSemana | null,
    reglas: ReglasEntrega,
    cerradoAhora: boolean,
  ): { horaRecogidaTipo: HoraRecogidaTipo; horaRecogida: string | null; fechaEntrega: string | null } {
    const tipo = dto.horaRecogidaTipo;
    if (!tipo && metodoEntrega === MetodoEntrega.RECOGER) {
      throw new BadRequestException('horaRecogidaTipo es obligatorio');
    }

    if (!tipo || tipo === HoraRecogidaTipo.LO_ANTES_POSIBLE) {
      if (cerradoAhora) {
        throw new ConflictException('El negocio está cerrado en este momento: elige día y hora');
      }
      if (reglas.anticipacionMinutos > 0) {
        throw new BadRequestException(
          `Este negocio requiere ${formatoDuracion(reglas.anticipacionMinutos)} de anticipación: elige día y hora`,
        );
      }
      return { horaRecogidaTipo: HoraRecogidaTipo.LO_ANTES_POSIBLE, horaRecogida: null, fechaEntrega: null };
    }

    if (!dto.horaRecogida) {
      throw new BadRequestException(
        metodoEntrega === MetodoEntrega.DOMICILIO ? 'Elige una hora de entrega' : 'Elige una hora de recogida',
      );
    }
    const fechaEntrega = validarEntregaProgramada(
      horario,
      { fecha: dto.fechaEntrega, hora: dto.horaRecogida },
      reglas,
    );
    return { horaRecogidaTipo: HoraRecogidaTipo.HORA_ESPECIFICA, horaRecogida: dto.horaRecogida, fechaEntrega };
  }

  /**
   * DOMICILIO requires a puntoEnvioId that belongs to this tenant and is
   * activo — 404 for both "doesn't exist" and "belongs to another tenant"
   * (same convention as everywhere else: never confirm another tenant's
   * resource exists) and also for "inactive" (inactive points are never
   * exposed via the public list either, so from the client's perspective an
   * inactive point isn't observably different from a nonexistent one).
   * RECOGER ignores puntoEnvioId entirely even if the client sent one.
   */
  private async resolverPuntoEnvio(tenantId: string, metodoEntrega: MetodoEntrega, puntoEnvioId: string | undefined) {
    if (metodoEntrega !== MetodoEntrega.DOMICILIO) {
      return null;
    }

    if (!puntoEnvioId) {
      throw new BadRequestException('Elige un punto de envío');
    }

    const puntoEnvio = await this.prisma.puntoEnvio.findUnique({ where: { id: puntoEnvioId } });
    if (!puntoEnvio || puntoEnvio.tenantId !== tenantId || !puntoEnvio.activo) {
      throw new NotFoundException('Punto de envío no encontrado');
    }

    return puntoEnvio;
  }

  /**
   * direccionCalle/Numero/Colonia are required only when metodoEntrega =
   * DOMICILIO — RECOGER forces all four fields to null regardless of what
   * the client sent, same convention as horaRecogida/horaRecogidaTipo above.
   * direccionReferencias is always optional, even for DOMICILIO.
   */
  private resolverDireccionEntrega(metodoEntrega: MetodoEntrega, dto: CreatePublicOrderDto): DireccionFields {
    if (metodoEntrega !== MetodoEntrega.DOMICILIO) {
      return DIRECCION_VACIA;
    }

    const campos = {
      direccionCalle: dto.direccionCalle,
      direccionNumero: dto.direccionNumero,
      direccionColonia: dto.direccionColonia,
    };
    const faltantes = Object.entries(campos)
      .filter(([, valor]) => !valor?.trim())
      .map(([campo]) => campo);
    if (faltantes.length > 0) {
      throw new BadRequestException(`Faltan datos de dirección: ${faltantes.join(', ')}`);
    }

    return {
      direccionCalle: dto.direccionCalle!.trim(),
      direccionNumero: dto.direccionNumero!.trim(),
      direccionColonia: dto.direccionColonia!.trim(),
      direccionReferencias: dto.direccionReferencias?.trim() || null,
    };
  }

  /**
   * Validates each cart line's modifierOptionIds against the ModifierGroups
   * actually assigned to that line's product, and returns the snapshot data
   * (nombre/precioAdicional) needed to create each OrderItem's
   * OrderItemModifier rows, plus the total extra to add to the order.
   *
   * The returned snapshots are ordered by `ProductModifierGroup.orden` (the
   * same field the public catalog already orders by, see
   * `PublicService.getCatalog`) — never by the order `modifierOptionIds`
   * arrived in the request body. That keeps the order the client sends
   * (whatever it happens to be) from leaking into what gets persisted and
   * later shown in the "pedido recibido" notification; it's derived purely
   * from `orden`, never from comparing modifier/group names. Options
   * selected within the same group keep their original relative order
   * (Array.prototype.sort is a stable sort) — only the grouping itself is
   * reordered.
   *
   * No TenantPrismaService here — same reason as the rest of this method:
   * this is a public, unauthenticated endpoint (tenant resolved from the
   * slug, not a JWT), so tenantId is passed explicitly into every where.
   */
  private async resolverModificadores(
    tenantId: string,
    productIds: string[],
    items: CreatePublicOrderDto['items'],
  ): Promise<{
    modificadoresPorItem: { modifierOptionId: string; nombreGrupo: string; nombre: string; precioAdicional: number }[][];
    modifiersExtraTotal: number;
  }> {
    const asignaciones = await this.prisma.productModifierGroup.findMany({
      where: {
        productId: { in: productIds },
        modifierGroup: { tenantId, activo: true },
      },
      include: {
        modifierGroup: {
          include: { opciones: { where: { activo: true } } },
        },
      },
    });

    type GrupoConOpciones = (typeof asignaciones)[number]['modifierGroup'];
    // orden viene de la asignación producto-grupo (ProductModifierGroup),
    // no del ModifierGroup en sí — mismo campo que ya ordena los grupos en
    // PublicService.getCatalog.
    const gruposPorProducto = new Map<string, { orden: number; grupo: GrupoConOpciones }[]>();
    for (const asignacion of asignaciones) {
      const lista = gruposPorProducto.get(asignacion.productId) ?? [];
      lista.push({ orden: asignacion.orden, grupo: asignacion.modifierGroup });
      gruposPorProducto.set(asignacion.productId, lista);
    }

    const modificadoresPorItem: { modifierOptionId: string; nombreGrupo: string; nombre: string; precioAdicional: number }[][] = [];
    let modifiersExtraTotal = 0;

    for (const item of items) {
      const asignacionesProducto = gruposPorProducto.get(item.productId) ?? [];
      const grupos = asignacionesProducto.map((a) => a.grupo);
      const optionIds = item.modifierOptionIds ?? [];

      // a) Every selected option must belong to a group assigned to this
      // product — 404 for anything else, same "never confirm a foreign
      // resource exists" principle as the rest of this service.
      const optionIndex = new Map<
        string,
        { grupo: GrupoConOpciones; ordenGrupo: number; opcion: GrupoConOpciones['opciones'][number] }
      >();
      for (const { orden, grupo } of asignacionesProducto) {
        for (const opcion of grupo.opciones) {
          optionIndex.set(opcion.id, { grupo, ordenGrupo: orden, opcion });
        }
      }

      const seleccionPorGrupo = new Map<string, string[]>();
      for (const optionId of optionIds) {
        const found = optionIndex.get(optionId);
        if (!found) {
          throw new NotFoundException('Una opción seleccionada no está disponible para este producto');
        }
        const seleccionadas = seleccionPorGrupo.get(found.grupo.id) ?? [];
        seleccionadas.push(optionId);
        seleccionPorGrupo.set(found.grupo.id, seleccionadas);
      }

      // b) obligatorio + UNICA needs exactly 1; obligatorio + MULTIPLE needs
      // at least 1; !obligatorio allows 0.
      // c) UNICA never allows more than 1, even when the group is optional.
      for (const grupo of grupos) {
        const seleccionadas = seleccionPorGrupo.get(grupo.id) ?? [];
        if (grupo.tipoSeleccion === TipoSeleccion.UNICA && seleccionadas.length > 1) {
          throw new BadRequestException(`"${grupo.nombre}" solo admite una opción`);
        }
        if (grupo.obligatorio && grupo.tipoSeleccion === TipoSeleccion.UNICA && seleccionadas.length !== 1) {
          throw new BadRequestException(`Elige una opción de "${grupo.nombre}"`);
        }
        if (grupo.obligatorio && grupo.tipoSeleccion === TipoSeleccion.MULTIPLE && seleccionadas.length < 1) {
          throw new BadRequestException(`Elige al menos una opción de "${grupo.nombre}"`);
        }
      }

      const snapshots = optionIds
        .map((optionId) => optionIndex.get(optionId)!)
        .sort((a, b) => a.ordenGrupo - b.ordenGrupo)
        .map(({ grupo, opcion }) => ({
          modifierOptionId: opcion.id,
          nombreGrupo: grupo.nombre,
          nombre: opcion.nombre,
          precioAdicional: Number(opcion.precioAdicional),
        }));
      modificadoresPorItem.push(snapshots);

      const extraPorUnidad = snapshots.reduce((sum, s) => sum + s.precioAdicional, 0);
      modifiersExtraTotal += extraPorUnidad * item.cantidad;
    }

    return { modificadoresPorItem, modifiersExtraTotal: round2(modifiersExtraTotal) };
  }

  /**
   * Per-tenant sequential folio ("#1", "#2", ...), safe under concurrent
   * checkouts: a Postgres advisory lock scoped to the tenant id serializes
   * concurrent transactions racing for the same folio, so a plain
   * MAX(folio)+1 read can't be read twice before either write commits.
   * Must run inside the same transaction as the Order insert.
   */
  private async nextFolio(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
    const rows = await tx.$queryRaw<{ max: number | null }[]>`
      SELECT MAX(CAST(folio AS INTEGER)) AS max FROM orders WHERE "tenantId" = ${tenantId} AND tipo = 'B2C'
    `;
    const next = (rows[0]?.max ?? 0) + 1;
    return String(next);
  }
}
