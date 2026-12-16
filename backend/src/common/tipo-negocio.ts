import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TipoOrden, TipoStorefront } from '../../generated/prisma/enums';
import { reportar } from '../monitoreo/monitoreo';

/**
 * Tipos de negocio con comportamiento definido hoy. Todo lo que no esté aquí es un «tipo desconocido»: nunca se trata como
 * ninguno de los demás por default; se rechaza u omite. Estar aquí solo significa «conocido», NO da acceso a ninguna función:
 * cada función lista explícitamente los tipos que admite (`TIPOS_COMERCIO` u otra lista propia).
 */
export const TIPOS_SOPORTADOS: readonly TipoStorefront[] = [
  TipoStorefront.RETAIL_B2C,
  TipoStorefront.RETAIL_B2B,
  TipoStorefront.HOTEL,
  TipoStorefront.GIMNASIO,
];

/**
 * Menudeo, mayoreo y hotel: los tipos que usan pedidos, catálogo, promociones, pagos de pedidos, lealtad, reglas,
 * notificaciones, bot y tienda de hoy. El gimnasio NO está aquí a propósito (tiene sus propias funciones, ver docs/gimnasio.md).
 */
export const TIPOS_COMERCIO: readonly TipoStorefront[] = [
  TipoStorefront.RETAIL_B2C,
  TipoStorefront.RETAIL_B2B,
  TipoStorefront.HOTEL,
];

/** Tipos de orden que los procesos de cobro conocen. Una orden de otro tipo no se toca (se registra y se alerta). */
export const TIPOS_ORDEN_SOPORTADOS: readonly TipoOrden[] = [
  TipoOrden.B2C,
  TipoOrden.B2B,
  TipoOrden.RESERVA,
];

export function esTipoSoportado(tipo: unknown): tipo is TipoStorefront {
  return (
    typeof tipo === 'string' &&
    (TIPOS_SOPORTADOS as readonly string[]).includes(tipo)
  );
}

export function admiteTipo(
  tipo: unknown,
  admitidos: readonly TipoStorefront[],
): tipo is TipoStorefront {
  return (
    typeof tipo === 'string' && (admitidos as readonly string[]).includes(tipo)
  );
}

export const CODIGO_TIPO_NO_SOPORTADO = 'TIPO_NEGOCIO_NO_SOPORTADO';
export const MSG_TIPO_NO_SOPORTADO =
  'El tipo de este negocio todavía no está habilitado para esta función';

/** Tiempo mínimo entre dos reportes iguales (mismo negocio y mismo motivo): 6 horas. */
export const REPORTE_TIPO_CADA_MS = 6 * 60 * 60 * 1000;

/**
 * Deja constancia en el monitoreo de que algo se bloqueó u omitió por tipo desconocido. Una vez por negocio y por motivo cada
 * `REPORTE_TIPO_CADA_MS`. Solo lleva el negocio (slug o id), el motivo y el tipo: nunca datos de clientes. No lanza.
 */
export function reportarTipoNoSoportado(
  motivo: string,
  negocio?: string,
  tipo?: unknown,
): void {
  reportar(
    new Error(
      `Negocio de tipo no soportado — ${motivo} (tipo=${String(tipo).slice(0, 40)})`,
    ),
    {
      paso: 'tipo_no_soportado',
      clave: motivo,
      negocio,
      cadaMs: REPORTE_TIPO_CADA_MS,
    },
  );
}

/** Error claro y estable (con `code`) para un tipo de negocio sin soporte: 403 por defecto, 400 al crear. */
export function errorTipoNoSoportado(
  estado: 400 | 403 = 403,
): BadRequestException | ForbiddenException {
  const cuerpo = {
    statusCode: estado,
    error: estado === 400 ? 'Bad Request' : 'Forbidden',
    message: MSG_TIPO_NO_SOPORTADO,
    code: CODIGO_TIPO_NO_SOPORTADO,
  };
  return estado === 400
    ? new BadRequestException(cuerpo)
    : new ForbiddenException(cuerpo);
}

/**
 * Lanza si la función no admite el tipo. Solo un tipo DESCONOCIDO se reporta al monitoreo: que una función no admita un tipo
 * conocido (p. ej. gimnasio en algo de menudeo) es lo esperado, no una anomalía.
 */
export function exigirTipo(
  tipo: unknown,
  admitidos: readonly TipoStorefront[],
  motivo: string,
  opciones: { negocio?: string; estado?: 400 | 403 } = {},
): asserts tipo is TipoStorefront {
  if (admiteTipo(tipo, admitidos)) return;
  if (!esTipoSoportado(tipo))
    reportarTipoNoSoportado(motivo, opciones.negocio, tipo);
  throw errorTipoNoSoportado(opciones.estado);
}

/**
 * Filtro de Prisma para `Order`: solo pedidos de un tipo de orden soportado y de un negocio de menudeo, mayoreo u hotel. Lo usa
 * el webhook de Stripe para no actuar sobre un cobro que no le corresponde (para esos tres tipos es igual que sin filtro).
 */
export const SOLO_SOPORTADOS = {
  tipo: { in: [...TIPOS_ORDEN_SOPORTADOS] },
  tenant: { tipoStorefront: { in: [...TIPOS_COMERCIO] } },
};
