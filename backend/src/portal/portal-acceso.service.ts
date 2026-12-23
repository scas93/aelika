import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, createHmac, randomBytes } from 'crypto';
import type { Tenant } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { normalizarTelefono } from '../common/telefono';
import { CODIGOS_STORE } from './codigos-store';
import type { CodigosStore } from './codigos-store';
import { EnviarCodigoAccesoService } from './enviar-codigo-acceso.service';
import {
  LIMITES,
  MENSAJE_CODIGO_SOLICITADO,
  SESION_MS,
  codigoVisibleActivo,
  topeDiarioNegocio,
} from './portal-config';

export interface ContextoSolicitud {
  dispositivoId: string;
  userAgent?: string;
}

export interface ClienteResumen {
  id: string;
  nombre: string;
}

/** Cliente autorizado con el dato interno que usa el servicio; nunca sale en la API (se reduce a ClienteResumen). */
interface ClienteAutorizado extends ClienteResumen {
  ultimoAccesoAt: Date | null;
}

/** Granularidad máxima del «último acceso» al reanudar una sesión: a lo más una escritura por hora y cliente. */
const REANUDAR_MIN_MS = 60 * 60 * 1000;

export interface SesionValida {
  tenant: Tenant;
  sesionId: string;
  telefono: string;
  /** Cliente activo, o null si el teléfono (autorizado en varios clientes) todavía no elige. */
  cliente: ClienteResumen | null;
  clientes: ClienteResumen[];
}

const MENSAJE_SERVICIO =
  'No pudimos procesar tu solicitud en este momento, intenta de nuevo más tarde';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function secretoCodigos(): string {
  const s = process.env.PORTAL_OTP_SECRET ?? process.env.JWT_SECRET;
  if (!s) throw new Error('PORTAL_OTP_SECRET/JWT_SECRET no configurado');
  return s;
}

function hmacCodigo(
  tenantId: string,
  telefono: string,
  codigo: string,
): string {
  return createHmac('sha256', secretoCodigos())
    .update(`${tenantId}:${telefono}:${codigo}`)
    .digest('hex');
}

/** El código sale de la semilla y el secreto: al reenviar se obtiene el mismo sin haberlo guardado. */
function codigoDeSemilla(
  tenantId: string,
  telefono: string,
  semilla: string,
): string {
  const n = createHmac('sha256', secretoCodigos())
    .update(`codigo:${tenantId}:${telefono}:${semilla}`)
    .digest()
    .readUIntBE(0, 6);
  return (n % 1_000_000).toString().padStart(6, '0');
}

function esperaLegible(segundos: number): string {
  const minutos = Math.max(1, Math.ceil(segundos / 60));
  if (minutos < 60) return minutos === 1 ? '1 minuto' : `${minutos} minutos`;
  const horas = Math.ceil(minutos / 60);
  return horas === 1 ? '1 hora' : `${horas} horas`;
}

/**
 * Acceso al portal del cliente B2B (Fase 4, 4b): teléfono → código por WhatsApp → sesión.
 * Todo lo de aquí es público (sin JWT del panel); el negocio sale del `slug`.
 */
@Injectable()
export class PortalAccesoService {
  private readonly logger = new Logger(PortalAccesoService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CODIGOS_STORE) private readonly store: CodigosStore,
    private readonly envio: EnviarCodigoAccesoService,
  ) {}

  /** Negocio de mayoreo por slug. Inexistente o no B2B → 404 (el slug ya es público). */
  async resolverTenant(slug: string): Promise<Tenant> {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug } });
    if (!tenant || tenant.tipoStorefront !== 'RETAIL_B2B')
      throw new NotFoundException();
    return tenant;
  }

  private telefonoNormalizado(crudo: string): string {
    const t = normalizarTelefono(crudo);
    if (crudo.replace(/\D/g, '').length < 10 || t.length !== 10) {
      throw new BadRequestException('Escribe tu teléfono a 10 dígitos');
    }
    return t;
  }

  /** Clientes B2B activos del negocio donde el teléfono está autorizado. */
  private async clientesAutorizados(
    tenantId: string,
    telefono: string,
  ): Promise<ClienteAutorizado[]> {
    return this.prisma.cliente.findMany({
      where: {
        tenantId,
        canal: 'B2B',
        bajaAt: null,
        telefonos: { some: { tenantId, telefono } },
      },
      select: { id: true, nombre: true, ultimoAccesoAt: true },
      orderBy: { nombre: 'asc' },
    });
  }

  /**
   * Marca `Cliente.ultimoAccesoAt` (observabilidad del Dueño). Con `soloSiPasoUnaHora` escribe a lo más una vez por hora
   * y cliente: el `where` repite la condición, así que dos peticiones simultáneas no escriben dos veces. Nunca rompe el
   * acceso: si falla, solo se registra.
   */
  private async registrarAcceso(
    tenantId: string,
    clienteId: string,
    ahora: Date,
    soloSiPasoUnaHora = false,
  ): Promise<void> {
    try {
      await this.prisma.cliente.updateMany({
        where: {
          id: clienteId,
          tenantId,
          ...(soloSiPasoUnaHora
            ? {
                OR: [
                  { ultimoAccesoAt: null },
                  {
                    ultimoAccesoAt: {
                      lte: new Date(ahora.getTime() - REANUDAR_MIN_MS),
                    },
                  },
                ],
              }
            : {}),
        },
        data: { ultimoAccesoAt: ahora },
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo registrar el último acceso: ${String(error)}`,
      );
    }
  }

  // ---------------------------------------------------------------- pedir código

  /** Responde SIEMPRE lo mismo (exista o no el cliente). 429 al exceder límites; 503 si Redis no responde. */
  async pedirCodigo(
    slug: string,
    telefonoCrudo: string,
    ctx: ContextoSolicitud,
  ) {
    const tenant = await this.resolverTenant(slug);
    const telefono = this.telefonoNormalizado(telefonoCrudo);
    const respuesta = { ok: true, mensaje: MENSAJE_CODIGO_SOLICITADO };

    // Sin forma de entregar el código (ni "código visible" ni plantilla+webhook), el acceso está inerte: misma
    // respuesta, sin generar código ni consumir límites. Es lo que ocurre en producción hasta que haya plantilla.
    // El idioma es obligatorio: no hay valor por defecto (la plantilla de autenticación es de un idioma concreto).
    const puedeEnviar = Boolean(
      tenant.portalPlantillaNombre &&
      tenant.portalPlantillaIdioma &&
      tenant.botWebhookUrl,
    );
    if (!codigoVisibleActivo() && !puedeEnviar) {
      this.logger.warn(
        `Acceso al portal inerte para ${tenant.slug}: sin plantilla (nombre e idioma)/webhook y sin modo "código visible"`,
      );
      return respuesta;
    }

    // Límites (fallan cerrado). Cuentan igual los teléfonos que no son clientes.
    const dia = new Date().toISOString().slice(0, 10);
    let esperaSegundos: number | null = null;
    const claveNegocio = `portal:rl:neg:d:${tenant.id}:${dia}`;
    try {
      const limites = [
        {
          clave: `portal:rl:tel:h:${tenant.id}:${telefono}`,
          ttl: 3600,
          maximo: LIMITES.codigosPorTelefonoHora,
        },
        {
          clave: `portal:rl:tel:d:${tenant.id}:${telefono}`,
          ttl: 86400,
          maximo: LIMITES.codigosPorTelefonoDia,
        },
        {
          clave: `portal:rl:disp:d:${ctx.dispositivoId}`,
          ttl: 86400,
          maximo: LIMITES.codigosPorDispositivoDia,
        },
        {
          clave: claveNegocio,
          ttl: 86400,
          maximo: topeDiarioNegocio(),
        },
      ];
      const cuentas = await Promise.all(
        limites.map((l) => this.store.incrementar(l.clave, l.ttl)),
      );
      if (cuentas[cuentas.length - 1] === topeDiarioNegocio() + 1) {
        this.logger.warn(`Tope diario de códigos alcanzado en ${tenant.slug}`);
      }
      const excedidos = limites.filter((l, i) => cuentas[i] > l.maximo);
      if (excedidos.length > 0) {
        // Una solicitud rechazada no manda nada, así que no cuenta: insistir no alarga el bloqueo.
        await Promise.all(limites.map((l) => this.store.descontar(l.clave)));
        // Si se pasó de varios, manda el que tarda más en liberarse.
        esperaSegundos = Math.max(
          ...(await Promise.all(
            excedidos.map((l) => this.store.segundosRestantes(l.clave)),
          )),
        );
      }
    } catch (error) {
      this.logger.error(`Redis no responde al pedir código: ${String(error)}`);
      throw new ServiceUnavailableException(MENSAJE_SERVICIO);
    }
    if (esperaSegundos !== null) {
      throw new HttpException(
        `Pediste demasiados códigos. Intenta de nuevo en ${esperaLegible(esperaSegundos)} o contáctanos`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const autorizados = await this.clientesAutorizados(tenant.id, telefono);
    if (autorizados.length === 0) {
      // El tope del negocio cuida los mensajes que de verdad se envían. A este número no se le manda nada, así que no lo gasta:
      // si no, cualquiera podría dejar sin códigos a los clientes pidiendo para números al azar.
      await this.store.descontar(claveNegocio).catch(() => undefined);
      return respuesta;
    }

    let codigo: string;
    try {
      const clave = `portal:otp:${tenant.id}:${telefono}`;
      // Reenviar repite el código vigente (sin reiniciar intentos ni vigencia): así sirve cualquiera de los mensajes.
      const vigente = await this.store.leerCodigo(clave);
      if (
        vigente &&
        vigente.restanSegundos >= LIMITES.minimoParaReenviarSegundos
      ) {
        codigo = codigoDeSemilla(tenant.id, telefono, vigente.semilla);
      } else {
        const semilla = randomBytes(16).toString('hex');
        codigo = codigoDeSemilla(tenant.id, telefono, semilla);
        await this.store.guardarCodigo(
          clave,
          hmacCodigo(tenant.id, telefono, codigo),
          LIMITES.vigenciaCodigoSegundos,
          semilla,
        );
      }
    } catch (error) {
      this.logger.error(
        `Redis no responde al guardar el código: ${String(error)}`,
      );
      throw new ServiceUnavailableException(MENSAJE_SERVICIO);
    }

    if (codigoVisibleActivo()) {
      // Solo para pruebas en staging; nunca en la respuesta HTTP.
      this.logger.warn(
        `[PORTAL_CODIGO] negocio=${tenant.slug} telefono=***${telefono.slice(-4)} codigo=${codigo}`,
      );
    }

    // El envío no se espera (el tiempo de respuesta no debe delatar si el número era cliente).
    void this.envio
      .enviar({
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        botWebhookUrl: tenant.botWebhookUrl,
        botWebhookSecret: tenant.botWebhookSecret,
        plantillaNombre: tenant.portalPlantillaNombre,
        plantillaIdioma: tenant.portalPlantillaIdioma,
        telefono,
        codigo,
      })
      .then((r) => {
        if (!r.enviado)
          this.logger.warn(
            `Código no enviado por WhatsApp (negocio=${tenant.slug}): ${r.motivo}`,
          );
      })
      .catch((e: unknown) =>
        this.logger.error(`Error al enviar el código: ${String(e)}`),
      );

    return respuesta;
  }

  // ---------------------------------------------------------------- verificar

  /** Valida el código y crea la sesión. Devuelve el token en claro (va solo a la cookie). */
  async verificar(
    slug: string,
    telefonoCrudo: string,
    codigo: string,
    ctx: ContextoSolicitud,
  ) {
    const tenant = await this.resolverTenant(slug);
    const telefono = this.telefonoNormalizado(telefonoCrudo);
    if (!/^\d{6}$/.test(codigo))
      throw new BadRequestException('Escribe el código de 6 dígitos');

    let resultado;
    try {
      resultado = await this.store.verificarCodigo(
        `portal:otp:${tenant.id}:${telefono}`,
        hmacCodigo(tenant.id, telefono, codigo),
        LIMITES.intentosPorCodigo,
      );
    } catch (error) {
      this.logger.error(
        `Redis no responde al verificar el código: ${String(error)}`,
      );
      throw new ServiceUnavailableException(MENSAJE_SERVICIO);
    }
    if (resultado === 'INCORRECTO')
      throw new UnauthorizedException('Código incorrecto');
    if (resultado === 'AGOTADO') {
      throw new UnauthorizedException(
        'Agotaste los intentos de este código. Pide uno nuevo',
      );
    }
    if (resultado === 'NO_EXISTE') {
      throw new UnauthorizedException(
        'El código venció o no existe. Pide uno nuevo',
      );
    }

    const autorizados = await this.clientesAutorizados(tenant.id, telefono);
    if (autorizados.length === 0)
      throw new UnauthorizedException('Código incorrecto o vencido');

    const token = randomBytes(32).toString('hex');
    const ahora = new Date();
    await this.prisma.sesionPortal.create({
      data: {
        tenantId: tenant.id,
        telefono,
        clienteId: autorizados.length === 1 ? autorizados[0].id : null,
        tokenHash: hashToken(token),
        dispositivoId: ctx.dispositivoId,
        userAgent: ctx.userAgent?.slice(0, 300) ?? null,
        creadaAt: ahora,
        ultimoUsoAt: ahora,
        venceAt: new Date(ahora.getTime() + SESION_MS),
      },
    });
    // Solo si ya hay cliente activo; con varios clientes en el teléfono se registra al elegir (elegirCliente).
    if (autorizados.length === 1)
      await this.registrarAcceso(tenant.id, autorizados[0].id, ahora);
    return { token, requiereSeleccion: autorizados.length > 1 };
  }

  // ---------------------------------------------------------------- sesión

  /**
   * Revalida y renueva. null = sin sesión válida (el controlador responde 401 y borra la cookie). Se revalida
   * CONTRA LA BASE en cada petición: negocio, teléfono en ClienteTelefono y cliente existente y no dado de baja.
   * Si el cliente activo dejó de ser válido pero el teléfono sigue autorizado en otro, la sesión sigue y vuelve a
   * la selección (sin pedir otro código); si no queda ninguno, la sesión se elimina.
   */
  async validarSesion(
    slug: string,
    token: string | undefined,
  ): Promise<SesionValida | null> {
    if (!token) return null;
    const tenant = await this.prisma.tenant.findUnique({ where: { slug } });
    if (!tenant || tenant.tipoStorefront !== 'RETAIL_B2B') return null;

    const sesion = await this.prisma.sesionPortal.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    const ahora = new Date();
    if (!sesion || sesion.tenantId !== tenant.id) return null;
    if (sesion.venceAt <= ahora) {
      await this.prisma.sesionPortal.delete({ where: { id: sesion.id } });
      return null;
    }

    const clientes = await this.clientesAutorizados(tenant.id, sesion.telefono);
    if (clientes.length === 0) {
      await this.prisma.sesionPortal.delete({ where: { id: sesion.id } });
      return null;
    }

    let activo = clientes.find((c) => c.id === sesion.clienteId) ?? null;
    if (!activo && clientes.length === 1) activo = clientes[0];

    await this.prisma.sesionPortal.update({
      where: { id: sesion.id },
      data: {
        ultimoUsoAt: ahora,
        venceAt: new Date(ahora.getTime() + SESION_MS),
        clienteId: activo?.id ?? null,
      },
    });
    // Reanudar: el cliente activo se compara contra su propio campo (ya viene en la consulta de arriba, sin leer más) y
    // solo se escribe si no tiene dato o pasó más de una hora.
    if (
      activo &&
      (!activo.ultimoAccesoAt ||
        ahora.getTime() - activo.ultimoAccesoAt.getTime() >= REANUDAR_MIN_MS)
    ) {
      await this.registrarAcceso(tenant.id, activo.id, ahora, true);
    }
    const resumen = (c: ClienteAutorizado): ClienteResumen => ({
      id: c.id,
      nombre: c.nombre,
    });
    return {
      tenant,
      sesionId: sesion.id,
      telefono: sesion.telefono,
      cliente: activo ? resumen(activo) : null,
      clientes: clientes.map(resumen),
    };
  }

  /** Elige (o cambia) el cliente activo entre los autorizados del teléfono. Otro cliente → 404. */
  async elegirCliente(sesion: SesionValida, clienteId: string) {
    const elegido = sesion.clientes.find((c) => c.id === clienteId);
    if (!elegido) throw new NotFoundException();
    await this.prisma.sesionPortal.update({
      where: { id: sesion.sesionId },
      data: { clienteId: elegido.id },
    });
    await this.registrarAcceso(sesion.tenant.id, elegido.id, new Date());
    return elegido;
  }

  async cerrar(token: string | undefined) {
    if (!token) return;
    await this.prisma.sesionPortal.deleteMany({
      where: { tokenHash: hashToken(token) },
    });
  }
}
