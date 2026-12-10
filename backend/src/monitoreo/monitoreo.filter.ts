import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request } from 'express';
import { limpiar, mensajeSeguro } from './limpiar';
import { Paso, reportar, yaReportado } from './monitoreo';

/**
 * Filtro global: reporta los 5xx a Sentry y deja en el log los rechazos esperados de las rutas públicas (sin alertar).
 * La respuesta al cliente es la de siempre (BaseExceptionFilter).
 */
@Catch()
export class MonitoreoExceptionFilter extends BaseExceptionFilter {
  private readonly rechazos = new Logger('Rechazo');

  catch(exception: unknown, host: ArgumentsHost) {
    let paraResponder = exception;
    try {
      const req = host.switchToHttp().getRequest<Request & { user?: { tenantId?: string } }>();
      const ruta = String((req.route as { path?: string } | undefined)?.path ?? '(sin ruta)');
      const negocio = typeof req.params?.slug === 'string' ? req.params.slug : req.user?.tenantId;
      const estado = estadoDe(exception);

      if (estado >= 500) {
        if (!yaReportado(exception)) {
          reportar(exception, { paso: pasoDeRuta(req.method, ruta), negocio, clave: undefined });
        }
      } else if (ruta.startsWith('/public')) {
        const motivo = exception instanceof HttpException ? motivoDe(exception) : mensajeSeguro(exception);
        this.rechazos.log(`${estado} ${req.method} ${ruta} negocio=${negocio ?? '-'}: ${motivo}`);
      }

      paraResponder = sinDatos(exception);
    } catch {
      // El monitoreo nunca cambia la respuesta.
    }
    super.catch(paraResponder, host);
  }
}

function estadoDe(exception: unknown): number {
  if (exception instanceof HttpException) return exception.getStatus();
  const estado = (exception as { statusCode?: unknown } | null)?.statusCode;
  return typeof estado === 'number' ? estado : 500;
}

function motivoDe(exception: HttpException): string {
  const cuerpo = exception.getResponse();
  const mensaje = typeof cuerpo === 'string' ? cuerpo : (cuerpo as { message?: unknown }).message;
  if (Array.isArray(mensaje)) return limpiar(mensaje.join('; '));
  return limpiar(typeof mensaje === 'string' ? mensaje : exception.message);
}

/**
 * BaseExceptionFilter escribe en el log el error completo cuando no es una excepción HTTP. Se le pasa una copia sin
 * datos personales (mismo stack, mensaje limpio). Las excepciones HTTP y los errores con statusCode van tal cual.
 */
function sinDatos(exception: unknown): unknown {
  if (!(exception instanceof Error) || exception instanceof HttpException) return exception;
  if (typeof (exception as { statusCode?: unknown }).statusCode === 'number') return exception;
  const copia = new Error(mensajeSeguro(exception));
  copia.name = exception.name;
  const marcos = (exception.stack ?? '').split('\n').filter((linea) => /^\s+at /.test(linea));
  copia.stack = [`${copia.name}: ${copia.message}`, ...marcos].join('\n');
  return copia;
}

export function pasoDeRuta(metodo: string, ruta: string): Paso {
  if (ruta.startsWith('/webhooks/stripe')) return 'webhook_stripe';
  if (ruta === '/public/tenants/:slug/orders' && metodo === 'POST') return 'crear_pedido';
  if (ruta === '/public/tenants/:slug/orders/:id/estado-pago') return 'iniciar_pago';
  if (ruta.startsWith('/public/tenants/')) return 'cargar_tienda';
  return 'api';
}
