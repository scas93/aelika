import { NotFoundException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { TenantB2cPublicGuard } from './tenant-b2b.guard';
import { CODIGO_TIENDA_NO_DISPONIBLE } from '../common/tienda-estado';

function contexto(slug: string) {
  return { switchToHttp: () => ({ getRequest: () => ({ params: { slug } }) }) } as unknown as ExecutionContext;
}

function guardCon(tenant: Record<string, unknown> | null) {
  const findUnique = jest.fn().mockResolvedValue(tenant);
  return { guard: new TenantB2cPublicGuard({ tenant: { findUnique } } as any), findUnique };
}

describe('TenantB2cPublicGuard: estado de la tienda', () => {
  it('tienda en borrador: 404 con TIENDA_NO_DISPONIBLE (catálogo, puntos de envío, pedidos y estado de pago)', async () => {
    const { guard } = guardCon({ tipoStorefront: 'RETAIL_B2C', estadoTienda: 'BORRADOR' });
    const err = await guard.canActivate(contexto('mi-tienda')).catch((e) => e);
    expect(err).toBeInstanceOf(NotFoundException);
    expect(err.getResponse()).toMatchObject({ code: CODIGO_TIENDA_NO_DISPONIBLE });
  });

  it('tienda publicada: pasa', async () => {
    const { guard } = guardCon({ tipoStorefront: 'RETAIL_B2C', estadoTienda: 'PUBLICADA' });
    await expect(guard.canActivate(contexto('mi-tienda'))).resolves.toBe(true);
  });

  it('mayoreo y hotel conservan su 404 genérico (sin código de borrador)', async () => {
    for (const tipoStorefront of ['RETAIL_B2B', 'HOTEL']) {
      const { guard } = guardCon({ tipoStorefront, estadoTienda: 'PUBLICADA' });
      const err = await guard.canActivate(contexto('x')).catch((e) => e);
      expect(err).toBeInstanceOf(NotFoundException);
      expect(err.getResponse()).not.toHaveProperty('code');
    }
  });

  it('slug inexistente: pasa (lo resuelve el servicio con su 404 de siempre)', async () => {
    const { guard } = guardCon(null);
    await expect(guard.canActivate(contexto('no-existe'))).resolves.toBe(true);
  });
});
