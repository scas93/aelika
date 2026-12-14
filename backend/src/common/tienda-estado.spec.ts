import { NotFoundException } from '@nestjs/common';
import { EstadoTienda, TipoStorefront } from '../../generated/prisma/enums';
import {
  CODIGO_TIENDA_NO_DISPONIBLE,
  assertTiendaPublicada,
  estadoInicialTienda,
  tiendaNoDisponible,
} from './tienda-estado';

describe('tienda-estado', () => {
  it('tiendaNoDisponible es un 404 con código estable y mensaje amable', () => {
    const err = tiendaNoDisponible();
    expect(err).toBeInstanceOf(NotFoundException);
    expect(err.getStatus()).toBe(404);
    expect(err.getResponse()).toMatchObject({ code: CODIGO_TIENDA_NO_DISPONIBLE, message: 'Esta tienda todavía no está disponible' });
  });

  it('assertTiendaPublicada rechaza el borrador y deja pasar lo publicado', () => {
    expect(() => assertTiendaPublicada({ estadoTienda: EstadoTienda.BORRADOR })).toThrow(NotFoundException);
    expect(() => assertTiendaPublicada({ estadoTienda: EstadoTienda.PUBLICADA })).not.toThrow();
  });

  it('solo el menudeo B2C nace en borrador; mayoreo y hotel nacen publicados', () => {
    expect(estadoInicialTienda(TipoStorefront.RETAIL_B2C)).toBe(EstadoTienda.BORRADOR);
    expect(estadoInicialTienda(TipoStorefront.RETAIL_B2B)).toBe(EstadoTienda.PUBLICADA);
    expect(estadoInicialTienda(TipoStorefront.HOTEL)).toBe(EstadoTienda.PUBLICADA);
  });
});
