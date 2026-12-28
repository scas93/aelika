import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomUUID } from 'crypto';
import type { Tenant } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { acotarATenant } from '../../prisma/tenant-prisma.service';
import { CODIGOS_STORE } from '../../portal/codigos-store';
import type { CodigosStore } from '../../portal/codigos-store';
import { EnviarCodigoAccesoService } from '../../portal/enviar-codigo-acceso.service';
import { reportarAviso } from '../../monitoreo/monitoreo';
import { bloquearSocio, bloquearTelefono } from '../recepcion-vista';
import { MSG_TELEFONO, telefonoGimnasio } from '../telefono';
import { MSG_DATOS, rechazoDeAcceso } from './acceso-errores';
import { nombreParaConfirmar } from './nombre';
import {
  LIMITES_SOCIO,
  SESION_SOCIO_MS,
  VERSION_AVISO,
  accesoDisponible,
  codigoEnLogActivo,
  puedeEnviarWhatsapp,
} from './tienda-config';

export const MSG_ACCESO_NO_DISPONIBLE =
  'Todavía no se puede entrar en línea. Pregunta en recepción.';
const MSG_SERVICIO =
  'No pudimos procesar tu solicitud. Intenta de nuevo en unos minutos.';
const MSG_CODIGO_BLOQUEADO =
  'Este código quedó bloqueado por demasiados intentos. Pide uno nuevo.';
export const MSG_AVISO =
  'Para continuar acepta el aviso de privacidad y confirma que eres mayor de edad.';
const MSG_PASO_VENCIDO =
  'Pasó demasiado tiempo. Vuelve a escribir tu número para recibir otro código.';
export const MSG_SESION_TERMINADA =
  'Tu sesión terminó. Vuelve a entrar con tu teléfono.';

// Sin tope por IP: detrás de Vercel y Railway la IP que ve la API es la de un servidor de borde compartido, no la del socio.
export interface ContextoSocio {
  userAgent?: string;
}

export interface SesionDeSocio {
  tenant: Tenant;
  sesionId: string;
  socio: { id: string; nombre: string; telefono: string };
}

export type ResultadoDeAcceso =
  | { paso: 'LISTO'; token: string }
  | { paso: 'CONFIRMAR'; pase: string; nombre: string; pideAviso: boolean }
  | { paso: 'REGISTRAR'; pase: string };

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

function secreto(): string {
  const s = process.env.PORTAL_OTP_SECRET ?? process.env.JWT_SECRET;
  if (!s) throw new Error('PORTAL_OTP_SECRET/JWT_SECRET no configurado');
  return s;
}
// El prefijo «gimnasio:» separa estos códigos de los de mayoreo aunque compartan el secreto.
const hmac = (texto: string) =>
  createHmac('sha256', secreto()).update(`gimnasio:${texto}`);
const hmacCodigo = (tenantId: string, tel: string, codigo: string) =>
  hmac(`${tenantId}:${tel}:${codigo}`).digest('hex');
const codigoDeSemilla = (tenantId: string, tel: string, semilla: string) =>
  (
    hmac(`codigo:${tenantId}:${tel}:${semilla}`).digest().readUIntBE(0, 6) %
    1_000_000
  )
    .toString()
    .padStart(6, '0');

const espera = (segundos: number) => {
  if (segundos < 90) return `${Math.max(1, segundos)} segundos`;
  const minutos = Math.ceil(segundos / 60);
  if (minutos < 60) return `${minutos} minutos`;
  const horas = Math.ceil(minutos / 60);
  return horas === 1 ? '1 hora' : `${horas} horas`;
};
const noDisponible = () =>
  rechazoDeAcceso(
    HttpStatus.SERVICE_UNAVAILABLE,
    'ACCESO_NO_DISPONIBLE',
    MSG_ACCESO_NO_DISPONIBLE,
  );
const pasoVencido = () =>
  rechazoDeAcceso(HttpStatus.UNAUTHORIZED, 'PASO_VENCIDO', MSG_PASO_VENCIDO);
const codigoBloqueado = () =>
  rechazoDeAcceso(
    HttpStatus.UNAUTHORIZED,
    'INTENTOS_AGOTADOS',
    MSG_CODIGO_BLOQUEADO,
  );
const faltaAviso = (mensaje: string) =>
  rechazoDeAcceso(HttpStatus.BAD_REQUEST, 'FALTA_AVISO', mensaje);
function exigirTelefono(entrada: string) {
  const telefono = telefonoGimnasio(entrada);
  if (!telefono)
    throw rechazoDeAcceso(
      HttpStatus.BAD_REQUEST,
      'TELEFONO_INVALIDO',
      MSG_TELEFONO,
    );
  return telefono;
}
const demasiados = (
  tipoError: 'ESPERA_REENVIO' | 'DEMASIADAS_SOLICITUDES',
  mensaje: string,
  segundos: number,
) =>
  new HttpException(
    {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      message: mensaje,
      code: 'DEMASIADOS_INTENTOS',
      reintentarEnSegundos: segundos,
      tipoError,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );

/**
 * Acceso del socio: teléfono → código por WhatsApp → sesión. El negocio ya viene resuelto y validado por el guard de la tienda.
 * Pedir un código responde igual para cualquier número: nadie aprende quién es socio sin demostrar que el teléfono es suyo.
 */
@Injectable()
export class AccesoSocioService {
  private readonly logger = new Logger(AccesoSocioService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CODIGOS_STORE) private readonly store: CodigosStore,
    private readonly envio: EnviarCodigoAccesoService,
  ) {}

  private db(tenantId: string) {
    return acotarATenant(this.prisma, tenantId);
  }

  /** Todo lo que toca Redis falla cerrado: sin almacén no se piden ni se verifican códigos. */
  private async conAlmacen<T>(accion: () => Promise<T>): Promise<T> {
    try {
      return await accion();
    } catch (e) {
      if (e instanceof HttpException) throw e;
      this.logger.error(
        `Redis no responde en el acceso del socio: ${String(e)}`,
      );
      throw rechazoDeAcceso(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SERVICIO_NO_DISPONIBLE',
        MSG_SERVICIO,
      );
    }
  }

  private claveBloqueo(tenantId: string, telefono: string) {
    return `gym:otp-bloqueado:${tenantId}:${telefono}`;
  }

  async pedirCodigo(tenant: Tenant, telefonoCrudo: string) {
    if (!accesoDisponible(tenant)) throw noDisponible();
    const telefono = exigirTelefono(telefonoCrudo);
    const respuesta = {
      ok: true,
      reenviarEnSegundos: LIMITES_SOCIO.esperaEntreCodigosSegundos,
    };

    const codigo = await this.conAlmacen(async () => {
      const claveEspera = `gym:otp-espera:${tenant.id}:${telefono}`;
      const libre = await this.store.reservar(
        claveEspera,
        String(Date.now() + LIMITES_SOCIO.esperaEntreCodigosSegundos * 1000),
        LIMITES_SOCIO.esperaEntreCodigosSegundos,
      );
      if (!libre) {
        const hasta = Number(await this.store.leer(claveEspera));
        const faltan = Math.max(1, Math.ceil((hasta - Date.now()) / 1000));
        throw demasiados(
          'ESPERA_REENVIO',
          `Espera ${espera(faltan)} para pedir otro código.`,
          faltan,
        );
      }
      await this.contarLimites(tenant, telefono, claveEspera);

      const clave = `gym:otp:${tenant.id}:${telefono}`;
      // Reenviar repite el código vigente (sin reiniciar intentos ni vigencia): así sirve cualquiera de los mensajes.
      const vigente = await this.store.leerCodigo(clave);
      if (
        vigente &&
        vigente.restanSegundos >= LIMITES_SOCIO.minimoParaReenviarSegundos
      )
        return codigoDeSemilla(tenant.id, telefono, vigente.semilla);
      const semilla = randomBytes(16).toString('hex');
      const nuevo = codigoDeSemilla(tenant.id, telefono, semilla);
      await this.store.guardarCodigo(
        clave,
        hmacCodigo(tenant.id, telefono, nuevo),
        LIMITES_SOCIO.vigenciaCodigoSegundos,
        semilla,
      );
      await this.store.borrar(this.claveBloqueo(tenant.id, telefono));
      return nuevo;
    });

    if (codigoEnLogActivo())
      this.logger.warn(
        `[GIMNASIO_CODIGO] negocio=${tenant.slug} telefono=***${telefono.slice(-4)} codigo=${codigo}`,
      );
    if (puedeEnviarWhatsapp(tenant))
      // No se espera: el tiempo de respuesta no depende de WhatsApp.
      void this.envio
        .enviar({
          tenantId: tenant.id,
          tenantSlug: tenant.slug,
          botWebhookUrl: tenant.botWebhookUrl,
          botWebhookSecret: tenant.botWebhookSecret,
          plantillaNombre: tenant.gimnasioPlantillaNombre,
          plantillaIdioma: tenant.gimnasioPlantillaIdioma,
          telefono,
          codigo,
        })
        .catch((e: unknown) =>
          this.logger.error(`Error al enviar el código: ${String(e)}`),
        );
    return respuesta;
  }

  private async contarLimites(
    tenant: Tenant,
    telefono: string,
    claveEspera: string,
  ) {
    const dia = new Date().toISOString().slice(0, 10);
    const claveNegocio = `gym:rl:neg:d:${tenant.id}:${dia}`;
    const limites = [
      {
        clave: `gym:rl:tel:h:${tenant.id}:${telefono}`,
        ttl: 3600,
        maximo: LIMITES_SOCIO.codigosPorTelefonoHora,
      },
      {
        clave: `gym:rl:tel:d:${tenant.id}:${telefono}`,
        ttl: 86400,
        maximo: LIMITES_SOCIO.codigosPorTelefonoDia,
      },
      {
        clave: claveNegocio,
        ttl: 86400,
        maximo: LIMITES_SOCIO.codigosPorNegocioDia,
      },
    ];
    const cuentas = await Promise.all(
      limites.map((l) => this.store.incrementar(l.clave, l.ttl)),
    );
    const excedidos = limites.filter((l, i) => cuentas[i] > l.maximo);
    if (excedidos.length === 0) return;

    // Una solicitud rechazada no manda nada: no cuenta, e insistir no alarga el bloqueo.
    await Promise.all(limites.map((l) => this.store.descontar(l.clave)));
    await this.store.borrar(claveEspera);
    if (
      excedidos.some((l) => l.clave === claveNegocio) &&
      (await this.store.reservar(
        `gym:alerta-tope:${tenant.id}:${dia}`,
        '1',
        86400,
      ))
    ) {
      this.logger.warn(`Tope diario de códigos alcanzado en ${tenant.slug}`);
      reportarAviso('tope diario de códigos del gimnasio alcanzado', {
        negocio: tenant.slug,
      });
    }
    const segundos = Math.max(
      ...(await Promise.all(
        excedidos.map((l) => this.store.segundosRestantes(l.clave)),
      )),
    );
    throw demasiados(
      'DEMASIADAS_SOLICITUDES',
      `Se pidieron demasiados códigos. Intenta de nuevo en ${espera(segundos)} o pregunta en recepción.`,
      segundos,
    );
  }

  async verificar(
    tenant: Tenant,
    telefonoCrudo: string,
    codigo: string,
    ctx: ContextoSocio,
  ): Promise<ResultadoDeAcceso> {
    if (!accesoDisponible(tenant)) throw noDisponible();
    const telefono = exigirTelefono(telefonoCrudo);
    if (!/^\d{6}$/.test(codigo))
      throw rechazoDeAcceso(
        HttpStatus.BAD_REQUEST,
        'CODIGO_INVALIDO',
        MSG_DATOS.codigo,
      );
    const resultado = await this.conAlmacen(() =>
      this.store.verificarCodigo(
        `gym:otp:${tenant.id}:${telefono}`,
        hmacCodigo(tenant.id, telefono, codigo),
        LIMITES_SOCIO.intentosPorCodigo,
      ),
    );
    if (resultado === 'INCORRECTO')
      throw rechazoDeAcceso(
        HttpStatus.UNAUTHORIZED,
        'CODIGO_INCORRECTO',
        'Ese código no coincide. Revísalo o pide otro.',
      );
    // El almacén borra el código al agotarlo: se deja una marca para no decir después que «venció».
    const bloqueo = this.claveBloqueo(tenant.id, telefono);
    if (resultado === 'AGOTADO') {
      await this.conAlmacen(() =>
        this.store.escribir(bloqueo, '1', LIMITES_SOCIO.vigenciaCodigoSegundos),
      );
      throw codigoBloqueado();
    }
    if (resultado === 'NO_EXISTE')
      throw (await this.conAlmacen(() => this.store.leer(bloqueo)))
        ? codigoBloqueado()
        : rechazoDeAcceso(
            HttpStatus.UNAUTHORIZED,
            'CODIGO_VENCIDO',
            'El código venció. Pide uno nuevo.',
          );

    const socio = await this.db(tenant.id).socioGimnasio.findFirst({
      where: { telefono },
    });
    if (socio?.telefonoVerificadoAt && socio.aceptoAvisoAt)
      return {
        paso: 'LISTO',
        token: await this.crearSesion(tenant.id, socio.id, telefono, ctx),
      };

    const pase = randomBytes(32).toString('hex');
    await this.conAlmacen(() =>
      this.store.escribir(
        this.clavePase(tenant.id, pase),
        telefono,
        LIMITES_SOCIO.vigenciaPasoSegundos,
      ),
    );
    return socio
      ? {
          paso: 'CONFIRMAR',
          pase,
          nombre: nombreParaConfirmar(socio.nombre),
          pideAviso: !socio.aceptoAvisoAt,
        }
      : { paso: 'REGISTRAR', pase };
  }

  private clavePase(tenantId: string, pase: string) {
    return `gym:paso:${tenantId}:${hashToken(pase)}`;
  }

  /** El teléfono que ya demostró ser suyo quien trae este pase. */
  private async telefonoDelPase(tenantId: string, pase: string | undefined) {
    const telefono = pase
      ? await this.conAlmacen(() =>
          this.store.leer(this.clavePase(tenantId, pase)),
        )
      : null;
    if (!telefono) throw pasoVencido();
    return telefono;
  }

  private async gastarPase(tenantId: string, pase: string) {
    await this.conAlmacen(() =>
      this.store.borrar(this.clavePase(tenantId, pase)),
    );
  }

  /** «¿Eres Mariana L.?». Con «no» no se crea sesión ni se muestra nada: que lo corrija recepción. */
  async confirmar(
    tenant: Tenant,
    pase: string | undefined,
    soyYo: boolean,
    acepta: boolean,
    ctx: ContextoSocio,
  ): Promise<{ token: string | null }> {
    const telefono = await this.telefonoDelPase(tenant.id, pase);
    if (!soyYo) {
      await this.gastarPase(tenant.id, pase!);
      return { token: null };
    }
    const socio = await this.db(tenant.id).$transaction(async (tx) => {
      await bloquearTelefono(tx, tenant.id, telefono);
      const s = await tx.socioGimnasio.findFirst({ where: { telefono } });
      if (!s) throw pasoVencido();
      await bloquearSocio(tx, tenant.id, s.id);
      // Quien nunca aceptó el aviso (alta de recepción) lo acepta antes de entrar; a quien ya lo hizo no se le repite.
      if (!s.aceptoAvisoAt && acepta !== true) throw faltaAviso(MSG_AVISO);
      const ahora = new Date();
      // El nombre que capturó recepción no se toca.
      return tx.socioGimnasio.update({
        where: { id: s.id },
        data: {
          telefonoVerificadoAt: ahora,
          ...(s.aceptoAvisoAt
            ? {}
            : { aceptoAvisoAt: ahora, avisoVersion: VERSION_AVISO }),
        },
      });
    });
    await this.gastarPase(tenant.id, pase!);
    return {
      token: await this.crearSesion(tenant.id, socio.id, telefono, ctx),
    };
  }

  async registrar(
    tenant: Tenant,
    pase: string | undefined,
    datos: { nombre: string; correo?: string; acepta: boolean },
    ctx: ContextoSocio,
  ): Promise<{ token: string }> {
    const telefono = await this.telefonoDelPase(tenant.id, pase);
    if (datos.acepta !== true)
      throw faltaAviso(
        'Para crear tu cuenta acepta el aviso de privacidad y confirma que eres mayor de edad.',
      );
    const id = await this.db(tenant.id).$transaction(async (tx) => {
      await bloquearTelefono(tx, tenant.id, telefono);
      // Si recepción lo dio de alta mientras tanto, se vuelve a empezar y se le pregunta si es él.
      if (
        await tx.socioGimnasio.findFirst({
          where: { telefono },
          select: { id: true },
        })
      )
        throw pasoVencido();
      const nuevo = randomUUID();
      const ahora = new Date();
      await tx.socioGimnasio.create({
        data: {
          id: nuevo,
          nombre: datos.nombre,
          telefono,
          correo: datos.correo || null,
          creadoPorId: nuevo,
          creadoPorOrigen: 'SOCIO',
          telefonoVerificadoAt: ahora,
          aceptoAvisoAt: ahora,
          avisoVersion: VERSION_AVISO,
        } as never,
      });
      return nuevo;
    });
    await this.gastarPase(tenant.id, pase!);
    return { token: await this.crearSesion(tenant.id, id, telefono, ctx) };
  }

  private async crearSesion(
    tenantId: string,
    socioId: string,
    telefono: string,
    ctx: ContextoSocio,
  ) {
    const token = randomBytes(32).toString('hex');
    const ahora = new Date();
    await this.db(tenantId).sesionSocio.create({
      data: {
        socioId,
        telefono,
        tokenHash: hashToken(token),
        userAgent: ctx.userAgent?.slice(0, 300) ?? null,
        creadaAt: ahora,
        ultimoUsoAt: ahora,
        venceAt: new Date(ahora.getTime() + SESION_SOCIO_MS),
      } as never,
    });
    return token;
  }

  /** Se revalida contra la base en cada petición y se renueva. null = no hay sesión que valga. */
  async validarSesion(
    tenant: Tenant,
    token: string | undefined,
  ): Promise<SesionDeSocio | null> {
    if (!token) return null;
    const db = this.db(tenant.id);
    const sesion = await db.sesionSocio.findFirst({
      where: { tokenHash: hashToken(token) },
      include: { socio: true },
    });
    if (!sesion) return null;
    const ahora = new Date();
    if (
      sesion.venceAt <= ahora ||
      sesion.socio.telefono !== sesion.telefono ||
      // Sesiones abiertas antes de pedir el aviso a los socios de recepción: vuelven a entrar y lo aceptan.
      !sesion.socio.aceptoAvisoAt
    ) {
      await db.sesionSocio.deleteMany({ where: { id: sesion.id } });
      return null;
    }
    await db.sesionSocio.updateMany({
      where: { id: sesion.id },
      data: {
        ultimoUsoAt: ahora,
        venceAt: new Date(ahora.getTime() + SESION_SOCIO_MS),
      },
    });
    const { id, nombre, telefono } = sesion.socio;
    return { tenant, sesionId: sesion.id, socio: { id, nombre, telefono } };
  }

  async cerrar(tenant: Tenant, token: string | undefined) {
    if (!token) return;
    await this.db(tenant.id).sesionSocio.deleteMany({
      where: { tokenHash: hashToken(token) },
    });
  }
}
