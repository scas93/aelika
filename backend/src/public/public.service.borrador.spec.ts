import { NotFoundException } from '@nestjs/common';
import { PublicService } from './public.service';
import { CODIGO_TIENDA_NO_DISPONIBLE } from '../common/tienda-estado';
import type { CreatePublicOrderDto } from './dto/create-public-order.dto';

function servicio(tenant: Record<string, unknown> | null) {
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue(tenant) },
    product: { findMany: jest.fn() },
    diaSinEntrega: { findMany: jest.fn().mockResolvedValue([]) },
    order: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  const svc = new PublicService(prisma as never, null as never, null as never, null as never, null as never);
  return { svc, prisma };
}

const BORRADOR = { id: 't1', nombre: 'Nueva', estadoTienda: 'BORRADOR' };

describe('PublicService con la tienda en borrador', () => {
  it('getTenantInfo responde 404 TIENDA_NO_DISPONIBLE', async () => {
    const { svc } = servicio(BORRADOR);
    const err = await svc.getTenantInfo('nueva').catch((e) => e);
    expect(err).toBeInstanceOf(NotFoundException);
    expect(err.getResponse()).toMatchObject({ code: CODIGO_TIENDA_NO_DISPONIBLE });
  });

  it('createOrder no crea nada, aunque se llame directo (sin pasar por el guard)', async () => {
    const { svc, prisma } = servicio(BORRADOR);
    const dto = { items: [{ productId: 'p', cantidad: 1 }], metodoPago: 'EFECTIVO' } as unknown as CreatePublicOrderDto;
    const err = await svc.createOrder('nueva', dto).catch((e) => e);
    expect(err.getResponse()).toMatchObject({ code: CODIGO_TIENDA_NO_DISPONIBLE });
    expect(prisma.product.findMany).not.toHaveBeenCalled();
    expect(prisma.order.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('un slug inexistente conserva su 404 de siempre, sin código', async () => {
    const { svc } = servicio(null);
    const err = await svc.getTenantInfo('nada').catch((e) => e);
    expect(err).toBeInstanceOf(NotFoundException);
    expect(err.getResponse()).not.toHaveProperty('code');
  });

  it('publicada: getTenantInfo responde con el negocio', async () => {
    const { svc } = servicio({
      nombre: 'Vieja',
      logoUrl: null,
      estadoTienda: 'PUBLICADA',
      horarioAtencion: null,
      ubicacion: null,
      facturacionModo: 'DESACTIVADO',
      aceptaEfectivo: true,
      stripeAccountId: null,
      stripeChargesEnabled: false,
      tipoStorefront: 'RETAIL_B2C',
      anticipacionPickupMinutos: 0,
      anticipacionDomicilioMinutos: 0,
      diasMaxAgendarPickup: 0,
      diasMaxAgendarDomicilio: 0,
    });
    await expect(svc.getTenantInfo('vieja')).resolves.toMatchObject({ nombre: 'Vieja', tipoStorefront: 'RETAIL_B2C' });
  });
});
