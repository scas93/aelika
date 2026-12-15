import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import {
  EstadoCuenta,
  EstadoTienda,
  TipoStorefront,
} from '../../generated/prisma/enums';
import {
  ALTA_PASO_PLAN,
  ALTA_PASO_PUBLICAR,
  pasoAltaPendiente,
} from '../common/alta-pasos';
import { buildStorefrontUrl } from '../common/storefront-url';
import { corsOrigins } from '../common/cors';
import { stripeConectado, tarjetaDisponible } from '../common/metodos-pago';
import { AvisoPedidoNuevoService } from '../notificaciones/aviso-pedido-nuevo.service';
import { remitenteSeguro } from '../notificaciones/aviso-pedido-nuevo';
import { CorreoCuentaService } from '../correos/correo-cuenta.service';
import { armarCorreoBienvenida } from '../correos/correo-bienvenida';
import { reportarAviso } from '../monitoreo/monitoreo';
import {
  ACTOR_NEGOCIO,
  cambiosDe,
  finDePrueba,
  leerConfigPlataforma,
  registrarCambios,
} from '../plataforma/cuenta';
import { faltantesParaPublicar, SELECT_REQUISITOS } from './publicacion';

const MSG_PASO_NO_DISPONIBLE =
  'Este paso no está disponible porque tu alta ya terminó.';

@Injectable()
export class TenantPublicacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly avisos: AvisoPedidoNuevoService,
    private readonly correos: CorreoCuentaService,
  ) {}

  private negocio(tenantId: string) {
    return this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        ...SELECT_REQUISITOS,
        nombre: true,
        slug: true,
        giroNegocio: true,
        logoUrl: true,
        colorMarca: true,
        anticipacionPickupMinutos: true,
        diasMaxAgendarPickup: true,
        estadoCuenta: true,
        pruebaTerminaAt: true,
        planId: true,
        plan: { select: { id: true, nombre: true, precioMensual: true } },
      },
    });
  }

  private url(t: { slug: string; tipoStorefront: TipoStorefront }) {
    return buildStorefrontUrl(this.config, t.slug, t.tipoStorefront);
  }

  /** La prueba que tendrá si publica ahora (o la que ya tiene fecha). null = sin prueba: no se promete ninguna. */
  private async prueba(t: {
    estadoCuenta: EstadoCuenta;
    pruebaTerminaAt: Date | null;
  }) {
    if (t.estadoCuenta !== EstadoCuenta.EN_PRUEBA) return null;
    const config = await leerConfigPlataforma(this.prisma);
    if (t.pruebaTerminaAt)
      return { dias: config.pruebaDias, termina: t.pruebaTerminaAt };
    if (!config.pruebaActiva) return null;
    return {
      dias: config.pruebaDias,
      termina: finDePrueba(new Date(), config.pruebaDias),
    };
  }

  /** «Mi liga y QR» y paso 10. */
  async tienda(tenantId: string) {
    const t = await this.negocio(tenantId);
    const productos = await this.prisma.product.count({ where: { tenantId } });
    return {
      aplica: t.tipoStorefront === TipoStorefront.RETAIL_B2C,
      estadoTienda: t.estadoTienda,
      url: this.url(t),
      slug: t.slug,
      tieneProductos: productos > 0,
      pasoAlta: pasoAltaPendiente(t.pasoAlta, t.estadoTienda) ?? null,
    };
  }

  async plan(tenantId: string) {
    const t = await this.negocio(tenantId);
    const planes = await this.prisma.planAelika.findMany({
      where: { activo: true },
      orderBy: [{ precioMensual: 'asc' }, { nombre: 'asc' }],
      select: { id: true, nombre: true, precioMensual: true, porDefecto: true },
    });
    const elegido =
      planes.find((p) => p.id === t.planId) ??
      planes.find((p) => p.porDefecto) ??
      planes[0];
    return {
      planes: planes.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        precioMensual: p.precioMensual.toString(),
      })),
      planId: elegido?.id ?? null,
      prueba: await this.prueba(t),
      pasoAlta: pasoAltaPendiente(t.pasoAlta, t.estadoTienda) ?? null,
    };
  }

  async elegirPlan(tenantId: string, planId?: string | null) {
    const t = await this.negocio(tenantId);
    if (
      t.estadoTienda !== EstadoTienda.BORRADOR ||
      t.pasoAlta == null ||
      t.pasoAlta < ALTA_PASO_PLAN
    )
      throw new ConflictException(MSG_PASO_NO_DISPONIBLE);
    const hayPlanes = await this.prisma.planAelika.count({
      where: { activo: true },
    });
    // Sin id no se busca: un filtro vacío devolvería cualquier plan.
    const plan = planId
      ? await this.prisma.planAelika.findFirst({
          where: { id: planId, activo: true },
          select: { id: true },
        })
      : null;
    if (hayPlanes > 0 && !plan)
      throw new BadRequestException('Ese plan ya no está disponible.');
    await this.prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          planId: plan?.id ?? undefined,
          // Repetir el paso no retrocede el avance.
          pasoAlta: Math.max(t.pasoAlta!, ALTA_PASO_PLAN + 1),
        },
      });
      if (plan)
        await registrarCambios(
          tx,
          cambiosDe(
            {
              entidad: 'NEGOCIO',
              entidadId: tenantId,
              negocioId: tenantId,
              actor: ACTOR_NEGOCIO,
            },
            [['planId', t.planId, plan.id]],
          ),
        );
    });
    return this.plan(tenantId);
  }

  /** Paso 9: todo lo elegido, leído de la base. */
  async revision(tenantId: string, email: string) {
    const t = await this.negocio(tenantId);
    const avisos = await this.avisos.estado(tenantId);
    return {
      email,
      negocio: { nombre: t.nombre, giro: t.giroNegocio },
      url: this.url(t),
      marca: { color: t.colorMarca, logoUrl: t.logoUrl },
      venta: {
        horarioAtencion: t.horarioAtencion,
        anticipacionPickupMinutos: t.anticipacionPickupMinutos,
        diasMaxAgendarPickup: t.diasMaxAgendarPickup,
      },
      cobro: {
        efectivo: t.aceptaEfectivo,
        tarjeta: tarjetaDisponible(t),
        tarjetaPendiente: t.aceptaTarjeta && !stripeConectado(t),
      },
      avisos: {
        correo: avisos.correo.activo ? avisos.correo.destino : null,
        telegram: avisos.telegram.activo,
        telegramConectado: avisos.telegram.conectado,
      },
      plan: t.plan
        ? {
            nombre: t.plan.nombre,
            precioMensual: t.plan.precioMensual.toString(),
          }
        : null,
      prueba: await this.prueba(t),
      faltan:
        t.estadoTienda === EstadoTienda.BORRADOR
          ? faltantesParaPublicar(t)
          : [],
      estadoTienda: t.estadoTienda,
      pasoAlta: pasoAltaPendiente(t.pasoAlta, t.estadoTienda) ?? null,
    };
  }

  /** «Cambiar» el negocio desde el paso 9: solo el nombre (la liga es definitiva). */
  async cambiarNombre(tenantId: string, nombre: string) {
    const t = await this.negocio(tenantId);
    if (t.estadoTienda !== EstadoTienda.BORRADOR || t.pasoAlta == null)
      throw new ConflictException(MSG_PASO_NO_DISPONIBLE);
    await this.prisma.$transaction(async (tx) => {
      await tx.tenant.update({ where: { id: tenantId }, data: { nombre } });
      // El remitente del correo que el alta llenó con el nombre anterior sigue al nombre nuevo.
      const correo = await tx.notificacionCanalConfig.findUnique({
        where: { tenantId_tipo: { tenantId, tipo: 'CORREO' } },
      });
      const config = correo?.config as Record<string, unknown> | undefined;
      if (correo && config?.nombreRemitente === remitenteSeguro(t.nombre))
        await tx.notificacionCanalConfig.update({
          where: { id: correo.id },
          data: {
            config: { ...config, nombreRemitente: remitenteSeguro(nombre) },
          },
        });
    });
    return { nombre };
  }

  /** «Todavía no quiero publicar»: el alta termina y la tienda queda en borrador (se publica desde «Mi liga y QR»). */
  async publicarDespues(tenantId: string) {
    await this.prisma.tenant.updateMany({
      where: { id: tenantId, pasoAlta: ALTA_PASO_PUBLICAR },
      data: { pasoAlta: null },
    });
    return this.tienda(tenantId);
  }

  /** Solo la llama la petición que de verdad publicó, así que sale una vez. Nunca lanza. */
  async enviarBienvenida(tenantId: string, userId: string, origen?: string) {
    try {
      const t = await this.negocio(tenantId);
      if (t.tipoStorefront !== TipoStorefront.RETAIL_B2C) return;
      const user = await this.prisma.user.findFirstOrThrow({
        where: { id: userId, tenantId },
        select: { nombre: true, email: true },
      });
      const panel = origen && corsOrigins().includes(origen) ? origen : null;
      await this.correos.enviarArmado(
        user.email,
        armarCorreoBienvenida({
          nombre: user.nombre,
          url: this.url(t),
          panelUrl: panel && `${panel}/dashboard`,
          prueba: await this.prueba(t),
        }),
      );
    } catch {
      reportarAviso('No se pudo enviar el correo de bienvenida', {
        negocio: tenantId,
      });
    }
  }
}
