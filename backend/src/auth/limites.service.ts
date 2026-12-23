import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { CODIGOS_STORE, type CodigosStore } from '../portal/codigos-store';

export interface Limite {
  nombre: string;
  max: number;
  ventanaSeg: number;
}

const MIN = 60;
const HORA = 60 * MIN;

/**
 * Límites de las rutas de cuenta. Ventanas fijas, en Redis (compartidas entre instancias).
 *
 * Ninguno cuenta por IP: en Railway la IP que llega es la de un nodo de borde que comparten muchos usuarios, así que un tope
 * por IP los bloquearía entre sí. Tampoco hay topes globales: quien pruebe muchas cuentas no le gasta nada a otra.
 */
export const LIMITES = {
  /** Fallos con un correo desde dispositivos que nunca han entrado a esa cuenta. */
  loginCorreo: { nombre: 'login-correo', max: 10, ventanaSeg: 15 * MIN },
  loginCorreoHora: { nombre: 'login-correo-hora', max: 50, ventanaSeg: HORA },
  /** Fallos desde un dispositivo que ya había entrado: su contador es solo suyo. */
  loginDispositivo: {
    nombre: 'login-dispositivo',
    max: 10,
    ventanaSeg: 15 * MIN,
  },
  envioHora: { nombre: 'envio-hora', max: 5, ventanaSeg: HORA },
  envioDia: { nombre: 'envio-dia', max: 10, ventanaSeg: 24 * HORA },
} satisfies Record<string, Limite>;

/** Tiempo mínimo entre dos correos con código a la misma dirección. */
export const ESPERA_ENTRE_ENVIOS_SEG = 60;

export const hashClave = (valor: string) =>
  createHash('sha256').update(valor).digest('hex').slice(0, 32);

export function espera(segundos: number): string {
  if (segundos < 90) return `${segundos} segundos`;
  if (segundos < 90 * MIN) return `${Math.ceil(segundos / MIN)} minutos`;
  return `${Math.ceil(segundos / HORA)} horas`;
}

export function demasiadosIntentos(
  segundos: number,
  que = 'Hiciste varios intentos seguidos.',
) {
  return new HttpException(
    {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      message: `${que} Vuelve a probar en ${espera(segundos)}.`,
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
   * pasar (el login no debe caerse con Redis). Devuelve la clave contada, para `devolver` un intento que resultó bueno.
   */
  async consumir(
    limite: Limite,
    clave: string,
    { abierto = false, mensaje = undefined as string | undefined } = {},
  ): Promise<string | null> {
    const ahora = Math.floor(Date.now() / 1000);
    const ventana = Math.floor(ahora / limite.ventanaSeg);
    const contador = `cuenta:lim:${limite.nombre}:${hashClave(clave)}:${ventana}`;
    let n: number;
    try {
      n = await this.store.incrementar(contador, limite.ventanaSeg);
    } catch {
      if (abierto) return null;
      throw servicioNoDisponible();
    }
    if (n > limite.max)
      throw demasiadosIntentos(
        (ventana + 1) * limite.ventanaSeg - ahora,
        mensaje,
      );
    return contador;
  }

  /** Quita lo contado por `consumir`: solo los intentos fallidos deben acumularse. Nunca lanza. */
  async devolver(...contadores: (string | null)[]): Promise<void> {
    for (const c of contadores)
      if (c) await this.store.descontar(c).catch(() => undefined);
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
