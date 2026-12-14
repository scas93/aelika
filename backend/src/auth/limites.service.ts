import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import type { Request } from 'express';
import { CODIGOS_STORE, type CodigosStore } from '../portal/codigos-store';

export interface Limite {
  nombre: string;
  max: number;
  ventanaSeg: number;
}

const MIN = 60;
const HORA = 60 * MIN;

/** Límites de las rutas de cuenta. Ventanas fijas, en Redis (compartidas entre instancias). */
export const LIMITES = {
  registroIp: { nombre: 'registro-ip', max: 10, ventanaSeg: HORA },
  verificarIp: { nombre: 'verificar-ip', max: 30, ventanaSeg: 15 * MIN },
  reenvioIp: { nombre: 'reenvio-ip', max: 20, ventanaSeg: HORA },
  slugIp: { nombre: 'slug-ip', max: 60, ventanaSeg: MIN },
  loginIp: { nombre: 'login-ip', max: 50, ventanaSeg: 15 * MIN },
  loginCorreoIp: { nombre: 'login-correo-ip', max: 10, ventanaSeg: 15 * MIN },
  loginCorreo: { nombre: 'login-correo', max: 50, ventanaSeg: HORA },
  envioHora: { nombre: 'envio-hora', max: 5, ventanaSeg: HORA },
  envioDia: { nombre: 'envio-dia', max: 10, ventanaSeg: 24 * HORA },
} satisfies Record<string, Limite>;

/** Tiempo mínimo entre dos correos con código a la misma dirección. */
export const ESPERA_ENTRE_ENVIOS_SEG = 60;

/**
 * IP del cliente: la ÚLTIMA de X-Forwarded-For (la que agrega el proxy de Railway; las anteriores las puede escribir el
 * propio cliente) o, sin proxy, la de la conexión.
 */
export function ipCliente(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const ultima = (Array.isArray(xff) ? xff.join(',') : xff)
    ?.split(',')
    .pop()
    ?.trim();
  return ultima || req.socket?.remoteAddress || 'desconocida';
}

export const hashClave = (valor: string) =>
  createHash('sha256').update(valor).digest('hex').slice(0, 32);

export function espera(segundos: number): string {
  if (segundos < 90) return `${segundos} segundos`;
  if (segundos < 90 * MIN) return `${Math.ceil(segundos / MIN)} minutos`;
  return `${Math.ceil(segundos / HORA)} horas`;
}

export function demasiadosIntentos(segundos: number) {
  return new HttpException(
    {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      message: `Hiciste varios intentos seguidos. Vuelve a probar en ${espera(segundos)}.`,
      code: 'DEMASIADOS_INTENTOS',
      reintentarEnSegundos: segundos,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

export const servicioNoDisponible = () =>
  new ServiceUnavailableException(
    'No pudimos completar la solicitud. Intenta de nuevo en unos minutos.',
  );

@Injectable()
export class LimitesService {
  constructor(@Inject(CODIGOS_STORE) private readonly store: CodigosStore) {}

  /**
   * Cuenta un intento y lanza 429 si se pasó. Si Redis no responde: por defecto falla cerrado (503); con `abierto` deja
   * pasar (login y consulta de slug no deben caerse con Redis).
   */
  async consumir(
    limite: Limite,
    clave: string,
    { abierto = false } = {},
  ): Promise<void> {
    const ahora = Math.floor(Date.now() / 1000);
    const ventana = Math.floor(ahora / limite.ventanaSeg);
    let n: number;
    try {
      n = await this.store.incrementar(
        `cuenta:lim:${limite.nombre}:${hashClave(clave)}:${ventana}`,
        limite.ventanaSeg,
      );
    } catch {
      if (abierto) return;
      throw servicioNoDisponible();
    }
    if (n > limite.max)
      throw demasiadosIntentos((ventana + 1) * limite.ventanaSeg - ahora);
  }

  /** Reparto de correos con código por dirección: espera mínima + máximo por hora y por día. */
  async consumirEnvio(email: string): Promise<void> {
    const clave = `cuenta:espera:${hashClave(email)}`;
    const ahora = Date.now();
    let libre: boolean;
    let desde: string | null = null;
    try {
      libre = await this.store.reservar(
        clave,
        String(ahora),
        ESPERA_ENTRE_ENVIOS_SEG,
      );
      if (!libre) desde = await this.store.leer(clave);
    } catch {
      throw servicioNoDisponible();
    }
    if (!libre) {
      const restan =
        ESPERA_ENTRE_ENVIOS_SEG -
        Math.floor((ahora - Number(desde ?? ahora)) / 1000);
      throw demasiadosIntentos(Math.max(1, restan));
    }
    await this.consumir(LIMITES.envioHora, email);
    await this.consumir(LIMITES.envioDia, email);
  }
}
