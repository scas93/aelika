import { TenantService } from './tenant.service';

interface Estado {
  estadoTienda: string;
  publicadaAt: Date | null;
  estadoCuenta: string;
  pruebaTerminaAt: Date | null;
  tipoStorefront?: string;
  planId?: string | null;
  pasoAlta?: number | null;
  horarioAtencion?: unknown;
  aceptaEfectivo?: boolean;
}

function servicio(estado: Estado, config = { pruebaActiva: true, pruebaDias: 15 }) {
  const t: Estado = {
    tipoStorefront: 'RETAIL_B2C',
    planId: 'plan-1',
    // Lo imprescindible para poder publicar (ver publicacion.ts).
    pasoAlta: null,
    horarioAtencion: { lunes: { abierto: true } },
    aceptaEfectivo: true,
    ...estado,
  };
  const bitacora: unknown[] = [];
  const tx = {
    tenant: {
      // Simula la condición de la base: solo transiciona si hoy está en BORRADOR.
      updateMany: jest.fn().mockImplementation(async ({ where, data }) => {
        if (t.estadoTienda === where.estadoTienda) {
          Object.assign(t, data);
          return { count: 1 };
        }
        return { count: 0 };
      }),
      // Respeta el `select` como lo haría Prisma.
      findUniqueOrThrow: jest.fn().mockImplementation(async ({ select }) => Object.fromEntries(Object.keys(select).map((k) => [k, (t as never)[k]]))),
      update: jest.fn().mockImplementation(async ({ data }) => Object.assign(t, data)),
    },
    plataformaConfig: { upsert: jest.fn().mockResolvedValue(config) },
    planAelika: { findFirst: jest.fn().mockResolvedValue({ id: 'plan-def' }) },
    cuentaCambio: { createMany: jest.fn().mockImplementation(async ({ data }) => bitacora.push(...data)) },
  };
  const prisma = { ...tx, $transaction: jest.fn().mockImplementation(async (fn: (x: typeof tx) => unknown) => fn(tx)) };
  return { svc: new TenantService(prisma as never, {} as never, {} as never), t, bitacora, tx };
}

const BORRADOR_NUEVO: Estado = { estadoTienda: 'BORRADOR', publicadaAt: null, estadoCuenta: 'EN_PRUEBA', pruebaTerminaAt: null };

describe('TenantService.publicar', () => {
  it('borrador → publicada y la prueba arranca 15 días después de publicar', async () => {
    const { svc } = servicio({ ...BORRADOR_NUEVO });
    const r = await svc.publicar('t1');
    expect(r.estadoTienda).toBe('PUBLICADA');
    expect(r.publicadaAt).toBeInstanceOf(Date);
    expect(r.estadoCuenta).toBe('EN_PRUEBA');
    expect(r.pruebaTerminaAt!.getTime() - r.publicadaAt!.getTime()).toBe(15 * 24 * 60 * 60 * 1000);
  });

  it('es idempotente: publicar otra vez no cambia la fecha de publicación ni reinicia o extiende la prueba', async () => {
    const { svc, bitacora } = servicio({ ...BORRADOR_NUEVO });
    const primera = await svc.publicar('t1');
    const filas = bitacora.length;
    const segunda = await svc.publicar('t1');
    expect(segunda).toEqual(primera);
    expect(bitacora).toHaveLength(filas);
  });

  it('con la prueba apagada a nivel plataforma, publicar deja el negocio ACTIVA y sin fecha de fin', async () => {
    const { svc } = servicio({ ...BORRADOR_NUEVO }, { pruebaActiva: false, pruebaDias: 15 });
    const r = await svc.publicar('t1');
    expect(r).toMatchObject({ estadoTienda: 'PUBLICADA', estadoCuenta: 'ACTIVA', pruebaTerminaAt: null });
  });

  it('un negocio ya publicado de antes (activo, sin fecha) no se modifica', async () => {
    const { svc, tx } = servicio({ estadoTienda: 'PUBLICADA', publicadaAt: null, estadoCuenta: 'ACTIVA', pruebaTerminaAt: null });
    const r = await svc.publicar('t1');
    expect(r).toEqual({ estadoTienda: 'PUBLICADA', publicadaAt: null, estadoCuenta: 'ACTIVA', pruebaTerminaAt: null });
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it('un negocio de mayoreo en borrador (no es del alta autoservicio) publica sin prueba', async () => {
    const { svc } = servicio({ ...BORRADOR_NUEVO, tipoStorefront: 'RETAIL_B2B', estadoCuenta: 'ACTIVA' });
    const r = await svc.publicar('t1');
    expect(r).toMatchObject({ estadoCuenta: 'ACTIVA', pruebaTerminaAt: null });
  });
});
