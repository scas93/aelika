import { NotFoundException } from '@nestjs/common';
import { EstadoTienda, TipoStorefront } from '../../generated/prisma/enums';
import { exigirTipoSoportado } from './tipo-negocio';

export const CODIGO_TIENDA_NO_DISPONIBLE = 'TIENDA_NO_DISPONIBLE';
export const MSG_TIENDA_NO_DISPONIBLE = 'Esta tienda todavía no está disponible';

/**
 * 404 de una tienda en BORRADOR. Mismo status que un slug inexistente (el proxy y las pantallas ya lo tratan así) pero con
 * `code` estable para que la tienda muestre un mensaje amable en vez de «No encontramos este negocio». Revelar que el slug
 * existe no filtra nada nuevo: la disponibilidad del slug ya es pública (GET /auth/slug-availability).
 */
export function tiendaNoDisponible(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: MSG_TIENDA_NO_DISPONIBLE,
    code: CODIGO_TIENDA_NO_DISPONIBLE,
  });
}

export function assertTiendaPublicada(tenant: { estadoTienda: EstadoTienda }): void {
  if (tenant.estadoTienda === EstadoTienda.BORRADOR) throw tiendaNoDisponible();
}

/**
 * Estado con el que nace un negocio dado de alta por el registro: solo menudeo B2C arranca en borrador. Un tipo desconocido no
 * recibe ningún estado por default: se rechaza (400).
 */
export function estadoInicialTienda(tipo: TipoStorefront): EstadoTienda {
  exigirTipoSoportado(tipo, 'estado inicial de la tienda', { estado: 400 });
  return tipo === TipoStorefront.RETAIL_B2C ? EstadoTienda.BORRADOR : EstadoTienda.PUBLICADA;
}
