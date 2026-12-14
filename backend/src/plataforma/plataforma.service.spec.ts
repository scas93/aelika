import { ConflictException, BadRequestException } from '@nestjs/common';
import { PlataformaService } from './plataforma.service';

function plan(over: Record<string, unknown> = {}) {
  return { id: 'p1', nombre: 'Plan Aelika', precioMensual: { toFixed: () => '0.00' }, activo: true, porDefecto: true, ...over };
}
const dec = (n: number) => ({ toFixed: (d: number) => n.toFixed(d) });

function servicio(opts: { planes?: any[]; tenant?: any; config?: any } = {}) {
  const bitacora: any[] = [];
  const planes = opts.planes ?? [plan()];
  const tx: any = {
    planAelika: {
      findMany: jest.fn().mockImplementation(async () => planes.filter((p) => p.porDefecto)),
      update: jest.fn().mockImplementation(async ({ where, data }) => {
        // Como Prisma: devuelve un objeto nuevo, sin mutar el que leyó el servicio antes.
        const i = planes.findIndex((x) => x.id === where.id);
        const definidos = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
        planes[i] = { ...planes[i], ...definidos, ...(data.precioMensual !== undefined ? { precioMensual: dec(data.precioMensual) } : {}) };
        return planes[i];
      }),
      create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'nuevo', ...data, precioMensual: dec(data.precioMensual) })),
    },
    tenant: {
      update: jest.fn().mockImplementation(async ({ data }) => ({ ...opts.tenant, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) })),
    },
    plataformaConfig: {
      upsert: jest.fn().mockResolvedValue(opts.config ?? { id: 'global', pruebaActiva: true, pruebaDias: 15 }),
      update: jest.fn().mockImplementation(async ({ data }) => ({ id: 'global', pruebaActiva: true, pruebaDias: 15, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) })),
    },
    cuentaCambio: { createMany: jest.fn().mockImplementation(async ({ data }) => bitacora.push(...data)) },
  };
  const prisma: any = {
    ...tx,
    planAelika: { ...tx.planAelika, findUnique: jest.fn().mockImplementation(async ({ where }) => { const p = planes.find((x) => x.id === where.id); return p ? { ...p } : null; }) },
    tenant: { ...tx.tenant, findFirst: jest.fn().mockResolvedValue(opts.tenant ?? null) },
    $transaction: jest.fn().mockImplementation(async (fn: any) => fn(tx)),
  };
  return { svc: new PlataformaService(prisma), bitacora, tx };
}

const NEGOCIO = { id: 't1', slug: 'x', planId: 'p1', estadoCuenta: 'ACTIVA', pruebaTerminaAt: null };

describe('PlataformaService: negocios', () => {
  it('cambia estado y fecha de prueba y deja en la bitácora valor anterior y nuevo', async () => {
    const { svc, bitacora } = servicio({ tenant: NEGOCIO });
    await svc.actualizarCuentaNegocio('x', { estadoCuenta: 'PAUSADA' as never, pruebaTerminaAt: '2027-01-05T00:00:00.000Z' });
    expect(bitacora).toEqual([
      expect.objectContaining({ entidad: 'NEGOCIO', negocioId: 't1', campo: 'estadoCuenta', anterior: 'ACTIVA', nuevo: 'PAUSADA', actor: 'PLATAFORMA' }),
      expect.objectContaining({ campo: 'pruebaTerminaAt', anterior: null, nuevo: '2027-01-05T00:00:00.000Z' }),
    ]);
  });

  it('un cambio que no cambia nada no deja bitácora', async () => {
    const { svc, bitacora } = servicio({ tenant: NEGOCIO });
    await svc.actualizarCuentaNegocio('x', { estadoCuenta: 'ACTIVA' as never });
    expect(bitacora).toEqual([]);
  });

  it('no asigna un plan inactivo', async () => {
    const { svc } = servicio({ tenant: NEGOCIO, planes: [plan(), plan({ id: 'p2', activo: false, porDefecto: false })] });
    await expect(svc.actualizarCuentaNegocio('x', { planId: 'p2' })).rejects.toThrow(ConflictException);
  });

  it('pruebaTerminaAt: null quita la fecha', async () => {
    const { svc, tx } = servicio({ tenant: { ...NEGOCIO, pruebaTerminaAt: new Date('2027-01-01T00:00:00Z') } });
    await svc.actualizarCuentaNegocio('x', { pruebaTerminaAt: null });
    expect(tx.tenant.update.mock.calls[0][0].data.pruebaTerminaAt).toBeNull();
  });
});

describe('PlataformaService: catálogo de planes (siempre un plan por defecto, activo)', () => {
  it('no deja quitar ni desactivar el plan por defecto', async () => {
    const { svc } = servicio();
    await expect(svc.actualizarPlan('p1', { porDefecto: false })).rejects.toThrow(ConflictException);
    await expect(svc.actualizarPlan('p1', { activo: false })).rejects.toThrow(ConflictException);
  });

  it('marcar otro plan como predeterminado desmarca el anterior y lo registra', async () => {
    const planes = [plan(), plan({ id: 'p2', porDefecto: false })];
    const { svc, bitacora } = servicio({ planes });
    await svc.actualizarPlan('p2', { porDefecto: true });
    expect(planes.map((p) => p.porDefecto)).toEqual([false, true]);
    expect(bitacora).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entidad: 'PLAN', entidadId: 'p1', campo: 'porDefecto', anterior: 'true', nuevo: 'false' }),
        expect.objectContaining({ entidad: 'PLAN', entidadId: 'p2', campo: 'porDefecto', anterior: 'false', nuevo: 'true' }),
      ]),
    );
  });

  it('un plan inactivo no puede ser el predeterminado', async () => {
    const { svc } = servicio({ planes: [plan(), plan({ id: 'p2', porDefecto: false, activo: false })] });
    await expect(svc.actualizarPlan('p2', { porDefecto: true })).rejects.toThrow(BadRequestException);
    await expect(svc.crearPlan({ nombre: 'X', precioMensual: 1, activo: false, porDefecto: true })).rejects.toThrow(BadRequestException);
  });

  it('cambiar nombre y precio queda registrado', async () => {
    const { svc, bitacora } = servicio();
    await svc.actualizarPlan('p1', { nombre: 'Aelika Pro', precioMensual: 499 });
    expect(bitacora).toEqual([
      expect.objectContaining({ campo: 'nombre', anterior: 'Plan Aelika', nuevo: 'Aelika Pro' }),
      expect.objectContaining({ campo: 'precioMensual', anterior: '0.00', nuevo: '499.00' }),
    ]);
  });
});

describe('PlataformaService: interruptor global de la prueba', () => {
  it('apagar la prueba y cambiar los días queda en la bitácora', async () => {
    const { svc, bitacora } = servicio();
    await svc.actualizarConfig({ pruebaActiva: false, pruebaDias: 30 });
    expect(bitacora).toEqual([
      expect.objectContaining({ entidad: 'CONFIG', campo: 'pruebaActiva', anterior: 'true', nuevo: 'false' }),
      expect.objectContaining({ campo: 'pruebaDias', anterior: '15', nuevo: '30' }),
    ]);
  });
});
