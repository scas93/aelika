import { NotFoundException } from '@nestjs/common';
import { PublicLealtadService } from './public-lealtad.service';
import { CODIGO_TIENDA_NO_DISPONIBLE } from '../common/tienda-estado';

describe('PublicLealtadService.altaCliente con la tienda en borrador', () => {
  it('no crea cliente ni tarjeta', async () => {
    const prisma = {
      tenant: { findUnique: jest.fn().mockResolvedValue({ id: 't1', nombre: 'Nueva', estadoTienda: 'BORRADOR' }) },
      loyaltyCard: { findUnique: jest.fn(), create: jest.fn() },
    };
    const clientes = { buscarOCrearParaLealtadPublico: jest.fn() };
    const svc = new PublicLealtadService(prisma as never, clientes as never, {} as never);

    const err = await svc.altaCliente('nueva', 'Ana', '5512345678').catch((e) => e);

    expect(err).toBeInstanceOf(NotFoundException);
    expect(err.getResponse()).toMatchObject({ code: CODIGO_TIENDA_NO_DISPONIBLE });
    expect(clientes.buscarOCrearParaLealtadPublico).not.toHaveBeenCalled();
    expect(prisma.loyaltyCard.create).not.toHaveBeenCalled();
  });
});
