import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { DiasSinEntregaController } from './dias-sin-entrega.controller';
import { DiasSinEntregaService } from './dias-sin-entrega.service';

const f = (s: string) => new Date(`${s}T00:00:00.000Z`);

function servicio(
  opciones: {
    existente?: boolean;
    entregas?: unknown[];
    pedidos?: unknown[];
  } = {},
) {
  const db = {
    diaSinEntrega: {
      findMany: jest.fn().mockResolvedValue([{ id: 'd1', fecha: f('2026-12-25'), nota: 'Navidad' }]),
      findFirst: jest.fn().mockResolvedValue(opciones.existente ? { id: 'd1' } : null),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'd2', ...data })),
      delete: jest.fn().mockResolvedValue({}),
    },
    order: { findMany: jest.fn().mockResolvedValue(opciones.pedidos ?? []) },
    entrega: {
      findMany: jest.fn().mockResolvedValue(opciones.entregas ?? []),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
  };
  return { db, service: new DiasSinEntregaService({ client: db } as never) };
}

describe('DiasSinEntregaService', () => {
  it('lista fechas como YYYY-MM-DD sin recorrerlas', async () => {
    const { service } = servicio();
    await expect(service.findAll()).resolves.toEqual([{ id: 'd1', fecha: '2026-12-25', nota: 'Navidad' }]);
  });

  it('marca una fecha sin tocar ninguna entrega y avisa de las afectadas (cuántas y de qué clientes)', async () => {
    const { db, service } = servicio({
      entregas: [
        {
          order: {
            folio: 'B-0007',
            clienteNombre: 'Ana',
            estadoPedido: 'CONFIRMADO_SURTIENDO',
            estadoPago: 'PAGADO',
            detalleB2b: { negocioNombre: 'Cafetería Sol' },
          },
        },
        {
          order: { folio: 'B-0009', clienteNombre: 'Luis', estadoPedido: 'PENDIENTE_CONFIRMACION', estadoPago: 'PENDIENTE', detalleB2b: null },
        },
      ],
    });
    const r = await service.create({ fecha: '2026-12-25', nota: ' Navidad ' });
    expect(r.dia).toEqual({ id: 'd2', fecha: '2026-12-25', nota: 'Navidad' });
    expect(r.afectadas.total).toBe(2);
    expect(r.afectadas.entregas.map((e) => [e.folio, e.cliente, e.pagado])).toEqual([
      ['B-0007', 'Cafetería Sol', true],
      ['B-0009', 'Luis', false],
    ]);
    // La consulta de afectadas es solo B2B, de esa fecha, sin canceladas ni pedidos cancelados.
    expect(db.entrega.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { fecha: f('2026-12-25'), estado: { not: 'CANCELADA' }, order: { tipo: 'B2B', cancelado: false } },
      }),
    );
    expect(db.entrega.update).not.toHaveBeenCalled();
    expect(db.entrega.updateMany).not.toHaveBeenCalled();
    expect(db.entrega.delete).not.toHaveBeenCalled();
  });

  it('sin entregas ese día: afectadas vacío', async () => {
    const { service } = servicio();
    const r = await service.create({ fecha: '2026-12-25' });
    expect(r.dia.nota).toBeNull();
    expect(r.afectadas).toEqual({ total: 0, entregas: [] });
  });

  it('menudeo: avisa de los pedidos agendados ese día (incluido «lo antes posible» por su fecha en CDMX), sin tocarlos', async () => {
    const pedido = (
      folio: string,
      fechaEntrega: string | null,
      createdAt: string,
      metodoPago = 'EFECTIVO',
    ) => ({
      folio,
      clienteNombre: `Cliente ${folio}`,
      estadoPedido: 'PENDIENTE_CONFIRMACION',
      metodoPago,
      createdAt: new Date(createdAt),
      detalleB2c: { fechaEntrega },
    });
    const { db, service } = servicio({
      pedidos: [
        pedido('1', '2026-12-25', '2026-12-20T18:00:00Z', 'TARJETA'),
        // Sin fecha, creado el 25 a las 23:30 de CDMX (ya 26 en UTC): cuenta.
        pedido('2', null, '2026-12-26T05:30:00Z'),
        // Sin fecha, creado el 24 a las 23:00 de CDMX (ya 25 en UTC): no cuenta.
        pedido('3', null, '2026-12-25T05:00:00Z'),
      ],
    });
    const r = await service.create({ fecha: '2026-12-25' });
    expect(r.afectadas.total).toBe(2);
    expect(r.afectadas.entregas.map((e) => [e.folio, e.pagado])).toEqual([
      ['1', true],
      ['2', false],
    ]);
    // Solo pagados (un intento de pago sin completar no cuenta), sin entregar y sin cancelar.
    expect(db.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tipo: 'B2C',
          cancelado: false,
          estadoPago: 'PAGADO',
          estadoPedido: { not: 'DESPACHADO' },
        }) as unknown,
      }),
    );
  });

  it('acepta fechas pasadas', async () => {
    const { service } = servicio();
    await expect(service.create({ fecha: '2020-01-01' })).resolves.toBeDefined();
  });

  it('rechaza fechas que no existen (400) y fechas repetidas (409)', async () => {
    await expect(servicio().service.create({ fecha: '2026-02-30' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(servicio({ existente: true }).service.create({ fecha: '2026-12-25' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('aislamiento: quitar el día de otro negocio (no visible con el cliente del tenant) da 404 y no borra', async () => {
    const { db, service } = servicio({ existente: false });
    await expect(service.remove('d-ajeno')).rejects.toBeInstanceOf(NotFoundException);
    expect(db.diaSinEntrega.delete).not.toHaveBeenCalled();
  });

  it('quita un día propio', async () => {
    const { db, service } = servicio({ existente: true });
    await service.remove('d1');
    expect(db.diaSinEntrega.delete).toHaveBeenCalledWith({ where: { id: 'd1' } });
  });
});

describe('DiasSinEntregaController: roles', () => {
  const roles = (metodo: keyof DiasSinEntregaController) =>
    Reflect.getMetadata(ROLES_KEY, DiasSinEntregaController.prototype[metodo]) as Role[] | undefined;

  it('marcar y quitar: solo Gerente y Dueño (el Operador queda fuera)', () => {
    for (const m of ['create', 'remove'] as const) {
      expect(roles(m)).toEqual([Role.GERENTE, Role.DUENO]);
      expect(roles(m)).not.toContain(Role.OPERADOR);
    }
  });

  it('leer la lista: sin restricción de rol (los 3 roles)', () => {
    expect(roles('findAll')).toBeUndefined();
  });
});
