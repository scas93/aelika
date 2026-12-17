import { NotFoundException } from '@nestjs/common';
import { SociosService } from './socios.service';

jest.mock('./liquidacion', () => ({
  liquidarDelSocio: jest.fn().mockRejectedValue(new Error('falla de liquidación')),
}));
jest.mock('./recepcion-vista', () => ({
  ...jest.requireActual('./recepcion-vista'),
  bloquearSocio: jest.fn(),
}));

describe('SociosService.obtener con liquidación pendiente que falla', () => {
  it('no propaga el error de la liquidación: sigue leyendo la ficha', async () => {
    const db = {
      reservacion: { count: jest.fn().mockResolvedValue(2) },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({})),
      // Sin socio, la lectura posterior responde 404: prueba que se llegó después de la liquidación.
      socioGimnasio: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const svc = new SociosService({ client: db } as never, {} as never);
    await expect(svc.obtener('t1', 's1')).rejects.toBeInstanceOf(NotFoundException);
    expect(db.$transaction).toHaveBeenCalled();
    expect(db.socioGimnasio.findFirst).toHaveBeenCalled();
  });
});
