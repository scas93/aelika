import { EstadoCuenta, TipoStorefront } from '../../generated/prisma/enums';
import { cambiosDe, estadoCuentaInicial, finDePrueba, iniciarCuentaAlPublicar, presentarCuenta } from './cuenta';

const AHORA = new Date('2026-12-11T18:00:00.000Z');

function tx(
  tenant: Partial<{ tipoStorefront: string; estadoCuenta: string; pruebaTerminaAt: Date | null; planId: string | null }>,
  opts: { pruebaActiva?: boolean; pruebaDias?: number; planPorDefecto?: { id: string } | null } = {},
) {
  const actualizaciones: Record<string, unknown>[] = [];
  const bitacora: Record<string, unknown>[] = [];
  const db = {
    tenant: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        tipoStorefront: 'RETAIL_B2C',
        estadoCuenta: 'EN_PRUEBA',
        pruebaTerminaAt: null,
        planId: 'plan-1',
        ...tenant,
      }),
      update: jest.fn().mockImplementation(async ({ data }) => actualizaciones.push(data)),
    },
    plataformaConfig: { upsert: jest.fn().mockResolvedValue({ pruebaActiva: opts.pruebaActiva ?? true, pruebaDias: opts.pruebaDias ?? 15 }) },
    planAelika: { findFirst: jest.fn().mockResolvedValue(opts.planPorDefecto === undefined ? { id: 'plan-def' } : opts.planPorDefecto) },
    cuentaCambio: { createMany: jest.fn().mockImplementation(async ({ data }) => bitacora.push(...data)) },
  };
  return { db: db as never, actualizaciones, bitacora };
}

describe('plan / estado de cuenta / prueba: reglas puras', () => {
  it('la prueba termina 15 días después de publicar (días calendario)', () => {
    expect(finDePrueba(AHORA, 15).toISOString()).toBe('2026-12-26T18:00:00.000Z');
  });

  it('solo el menudeo B2C nace «en prueba»; mayoreo y hotel, activos', () => {
    expect(estadoCuentaInicial(TipoStorefront.RETAIL_B2C)).toBe(EstadoCuenta.EN_PRUEBA);
    expect(estadoCuentaInicial(TipoStorefront.RETAIL_B2B)).toBe(EstadoCuenta.ACTIVA);
    expect(estadoCuentaInicial(TipoStorefront.HOTEL)).toBe(EstadoCuenta.ACTIVA);
  });

  it('la bitácora solo registra lo que cambió, con valor anterior y nuevo', () => {
    const base = { entidad: 'NEGOCIO' as const, entidadId: 't', negocioId: 't', actor: 'PLATAFORMA' };
    const filas = cambiosDe(base, [
      ['estadoCuenta', 'EN_PRUEBA', 'PAUSADA'],
      ['planId', 'p1', 'p1'],
      ['pruebaTerminaAt', null, new Date('2026-12-26T00:00:00Z')],
    ]);
    expect(filas).toEqual([
      { ...base, campo: 'estadoCuenta', anterior: 'EN_PRUEBA', nuevo: 'PAUSADA' },
      { ...base, campo: 'pruebaTerminaAt', anterior: null, nuevo: '2026-12-26T00:00:00.000Z' },
    ]);
  });

  it('presentarCuenta expone plan, estado, fin de prueba y lo necesario para «si publicas hoy…»', () => {
    const c = presentarCuenta(
      { plan: { nombre: 'Plan Aelika', precioMensual: { toString: () => '499.00' } }, estadoCuenta: EstadoCuenta.EN_PRUEBA, pruebaTerminaAt: null },
      { pruebaActiva: true, pruebaDias: 15 },
    );
    expect(c).toEqual({ plan: { nombre: 'Plan Aelika', precioMensual: '499.00' }, estado: 'EN_PRUEBA', pruebaTerminaAt: null, pruebaActiva: true, pruebaDias: 15 });
  });
});

describe('iniciarCuentaAlPublicar', () => {
  it('menudeo B2C en prueba sin fecha: la prueba arranca a 15 días y queda en la bitácora', async () => {
    const { db, actualizaciones, bitacora } = tx({});
    await iniciarCuentaAlPublicar(db, 't1', AHORA);
    expect(actualizaciones).toEqual([{ pruebaTerminaAt: new Date('2026-12-26T18:00:00.000Z') }]);
    expect(bitacora).toEqual([expect.objectContaining({ campo: 'pruebaTerminaAt', anterior: null, nuevo: '2026-12-26T18:00:00.000Z', actor: 'SISTEMA', negocioId: 't1' })]);
  });

  it('respeta los días configurados por la plataforma', async () => {
    const { db, actualizaciones } = tx({}, { pruebaDias: 30 });
    await iniciarCuentaAlPublicar(db, 't1', AHORA);
    expect(actualizaciones[0]).toEqual({ pruebaTerminaAt: new Date('2027-01-10T18:00:00.000Z') });
  });

  it('con la prueba apagada a nivel plataforma el negocio pasa directo a ACTIVA y sin fecha', async () => {
    const { db, actualizaciones, bitacora } = tx({}, { pruebaActiva: false });
    await iniciarCuentaAlPublicar(db, 't1', AHORA);
    expect(actualizaciones).toEqual([{ estadoCuenta: 'ACTIVA' }]);
    expect(bitacora).toEqual([expect.objectContaining({ campo: 'estadoCuenta', anterior: 'EN_PRUEBA', nuevo: 'ACTIVA' })]);
  });

  it.each([
    ['negocio activo existente (nunca en prueba)', { estadoCuenta: 'ACTIVA' }],
    ['mayoreo', { tipoStorefront: 'RETAIL_B2B', estadoCuenta: 'ACTIVA' }],
    ['hotel', { tipoStorefront: 'HOTEL', estadoCuenta: 'ACTIVA' }],
    ['pausado por el operador antes de publicar', { estadoCuenta: 'PAUSADA' }],
    ['prueba ya iniciada (no se reinicia ni se extiende)', { pruebaTerminaAt: new Date('2026-12-20T00:00:00Z') }],
  ])('no toca la cuenta de: %s', async (_nombre, tenant) => {
    const { db, actualizaciones, bitacora } = tx(tenant);
    await iniciarCuentaAlPublicar(db, 't1', AHORA);
    expect(actualizaciones).toEqual([]);
    expect(bitacora).toEqual([]);
  });

  it('sin plan asignado se le da el plan por defecto', async () => {
    const { db, actualizaciones } = tx({ planId: null });
    await iniciarCuentaAlPublicar(db, 't1', AHORA);
    expect(actualizaciones[0]).toMatchObject({ planId: 'plan-def' });
  });

  it('sin plan por defecto configurado no falla: la prueba arranca igual y el negocio queda sin plan', async () => {
    const { db, actualizaciones } = tx({ planId: null }, { planPorDefecto: null });
    const r = await iniciarCuentaAlPublicar(db, 't1', AHORA);
    expect(r.sinPlanPorDefecto).toBe(true);
    expect(actualizaciones).toEqual([{ pruebaTerminaAt: new Date('2026-12-26T18:00:00.000Z') }]);
  });
});
