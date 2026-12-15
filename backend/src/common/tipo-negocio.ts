import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TipoOrden, TipoStorefront } from '../../generated/prisma/enums';
import { reportar } from '../monitoreo/monitoreo';

/**
 * Tipos de negocio con comportamiento definido hoy. Todo lo que no esté aquí es un «tipo desconocido»: nunca se trata como
 * menudeo, mayoreo ni hotel por default. Se rechaza (operaciones propias de un tipo) o se omite (procesos automáticos) hasta
 * que una función lo habilite a propósito. Agregar un tipo nuevo a `TipoStorefront` NO lo vuelve soportado: hay que sumarlo
 * aquí y en cada función que lo admita.
 */
export const TIPOS_SOPORTADOS: readonly TipoStorefront[] = [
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

/** Lanza (y reporta) si el tipo no es uno de los soportados. */
export function exigirTipoSoportado(
  tipo: unknown,
  motivo: string,
  opciones: { negocio?: string; estado?: 400 | 403 } = {},
): asserts tipo is TipoStorefront {
  if (esTipoSoportado(tipo)) return;
  reportarTipoNoSoportado(motivo, opciones.negocio, tipo);
  throw errorTipoNoSoportado(opciones.estado);
}

/**
 * Filtro de Prisma para `Order`: solo pedidos de un tipo de orden y de un negocio soportados. Lo usa el webhook de Stripe para
 * no actuar sobre un cobro de un tipo desconocido (los tres tipos conocidos pasan igual que sin filtro).
 */
export const SOLO_SOPORTADOS = {
  tipo: { in: [...TIPOS_ORDEN_SOPORTADOS] },
  tenant: { tipoStorefront: { in: [...TIPOS_SOPORTADOS] } },
};
