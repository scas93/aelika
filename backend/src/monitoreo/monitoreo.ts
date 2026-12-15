import * as Sentry from '@sentry/node';
import { Logger } from '@nestjs/common';
import { limpiar, mensajeSeguro } from './limpiar';

// Envío de errores a Sentry (ver docs/monitoreo.md). Sin SENTRY_DSN no hace nada. Ninguna función de este archivo
// lanza: el monitoreo nunca puede afectar a un pedido, un pago o un aviso.

export type Paso =
  | 'api'
  | 'cargar_tienda'
  | 'crear_pedido'
  | 'iniciar_pago'
  | 'webhook_stripe'
  | 'cobro_sin_pedido'
  | 'tipo_no_soportado'
  | 'aviso';

export interface ContextoError {
  paso: Paso;
  /** Slug del negocio, o su id cuando no se tiene el slug. */
  negocio?: string;
  pedidoId?: string;
  /** Agrupa en una sola incidencia errores cuyo mensaje o stack varía. */
  clave?: string;
  /** Tiempo mínimo entre dos envíos iguales (cuida la cuota; Sentry decide cuándo manda correo). */
  cadaMs?: number;
}

const REPETICION_MS = 5 * 60 * 1000;
const MAX_RECORDADOS = 500;

const logger = new Logger('Monitoreo');
const enviados = new Map<string, number>();
const reportados = new WeakSet<object>();
let activo = false;

export function iniciarMonitoreo(): boolean {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return false;
  try {
    const ambiente = process.env.SENTRY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || 'local';
    const version = process.env.RAILWAY_GIT_COMMIT_SHA || 'desconocida';
    Sentry.init({
      dsn,
      environment: ambiente,
      release: version,
      // La alerta de errores filtra por esta etiqueta (la tienda usa además tipo=red).
      initialScope: { tags: { tipo: 'error' } },
      // Solo lo que se reporta a propósito y los errores que tumbarían el proceso: sin instrumentación automática de
      // HTTP, consola ni base de datos, que es por donde se colarían datos personales.
      defaultIntegrations: false,
      integrations: [
        Sentry.onUncaughtExceptionIntegration(),
        // 'strict' conserva el comportamiento de Node: una promesa rechazada sin manejar sigue tumbando el proceso.
        Sentry.onUnhandledRejectionIntegration({ mode: 'strict' }),
        Sentry.linkedErrorsIntegration(),
      ],
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      beforeSend: sanearEvento,
    });
    activo = true;
    logger.log(`Monitoreo de errores activo (ambiente=${ambiente}, versión=${version})`);
  } catch (error) {
    logger.warn(`No se pudo iniciar el monitoreo de errores: ${mensajeSeguro(error)}`);
  }
  return activo;
}

export function monitoreoActivo(): boolean {
  return activo;
}

/** Última barrera antes de salir del servidor: quita todo lo que pueda llevar datos personales. */
export function sanearEvento(evento: Sentry.ErrorEvent, pista?: Sentry.EventHint): Sentry.ErrorEvent {
  delete evento.request;
  delete evento.user;
  delete evento.server_name;
  delete evento.extra;
  delete evento.breadcrumbs;
  if (evento.message) evento.message = limpiar(evento.message);
  const original = pista?.originalException;
  const esPrisma = original instanceof Error && original.name.startsWith('PrismaClient');
  for (const valor of evento.exception?.values ?? []) {
    if (valor.value) valor.value = esPrisma ? mensajeSeguro(original) : limpiar(valor.value);
    for (const marco of valor.stacktrace?.frames ?? []) delete marco.vars;
  }
  return evento;
}

/** Marca un error ya reportado para que el filtro global no lo mande dos veces. */
export function marcarReportado<T>(error: T): T {
  if (typeof error === 'object' && error !== null) reportados.add(error);
  return error;
}

export function yaReportado(error: unknown): boolean {
  return typeof error === 'object' && error !== null && reportados.has(error);
}

export function reportar(error: unknown, contexto: ContextoError): void {
  if (!activo) return;
  try {
    const { paso, negocio, pedidoId, clave, cadaMs = REPETICION_MS } = contexto;
    const llave = [paso, clave ?? mensajeSeguro(error), negocio, pedidoId].join('|');
    const ahora = Date.now();
    if (ahora - (enviados.get(llave) ?? -Infinity) < cadaMs) return;
    if (enviados.size >= MAX_RECORDADOS) enviados.clear();
    enviados.set(llave, ahora);

    Sentry.withScope((scope) => {
      scope.setTag('paso', paso);
      if (negocio) scope.setTag('negocio', negocio);
      if (pedidoId) scope.setTag('pedido_id', pedidoId);
      scope.setFingerprint(clave ? [paso, clave] : ['{{ default }}', paso]);
      Sentry.captureException(error instanceof Error ? error : new Error(String(error)));
    });
  } catch (fallo) {
    logger.warn(`No se pudo reportar un error: ${mensajeSeguro(fallo)}`);
  }
}

/** Un aviso al negocio o al cliente que no salió. `motivo` es un texto fijo: agrupa la incidencia. */
export function reportarAviso(motivo: string, datos: { negocio?: string; pedidoId?: string; detalle?: unknown } = {}): void {
  const detalle = datos.detalle === undefined ? '' : `: ${mensajeSeguro(datos.detalle)}`;
  reportar(new Error(`Aviso fallido — ${motivo}${detalle}`), {
    paso: 'aviso',
    clave: motivo,
    negocio: datos.negocio,
    pedidoId: datos.pedidoId,
  });
}

/** Solo pruebas: olvida lo enviado y fuerza el estado. */
export function reiniciarParaPruebas(valor: boolean): void {
  activo = valor;
  enviados.clear();
}
