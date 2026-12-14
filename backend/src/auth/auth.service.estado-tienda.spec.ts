import { AuthService } from './auth.service';

function servicio() {
  const create = jest.fn().mockImplementation(async ({ data }) => ({
    id: 't1',
    ...data,
    users: [{ id: 'u1', email: data.users.create.email, rol: data.users.create.rol }],
  }));
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue(null), create },
    user: { findUnique: jest.fn().mockResolvedValue(null) },
    planAelika: { findFirst: jest.fn().mockResolvedValue({ id: 'plan-def' }) },
  };
  const jwt = { sign: jest.fn().mockReturnValue('token') };
  return { svc: new AuthService(prisma as never, jwt as never), create };
}

const base = {
  nombreNegocio: 'Pastelería Ana',
  slug: 'pasteleria-ana',
  nombreDueno: 'Ana',
  giroNegocio: 'OTRO',
  email: 'ana@correo.com',
  password: 'una-clave-larga',
};

describe('AuthService.crearCuenta: estado inicial de la tienda y de la cuenta', () => {
  it.each([
    ['RETAIL_B2C', 'BORRADOR'],
    ['RETAIL_B2B', 'PUBLICADA'],
    ['HOTEL', 'PUBLICADA'],
  ])('%s nace %s', async (tipoStorefront, esperado) => {
    const { svc, create } = servicio();
    await svc.crearCuenta({ ...base, tipoStorefront } as never, 'hash');
    expect(create.mock.calls[0][0].data.estadoTienda).toBe(esperado);
  });

  it.each([
    ['RETAIL_B2C', 'EN_PRUEBA'],
    ['RETAIL_B2B', 'ACTIVA'],
    ['HOTEL', 'ACTIVA'],
  ])('%s nace %s, con el plan por defecto y sin fecha de fin de prueba', async (tipoStorefront, esperado) => {
    const { svc, create } = servicio();
    await svc.crearCuenta({ ...base, tipoStorefront } as never, 'hash');
    const data = create.mock.calls[0][0].data;
    expect(data.estadoCuenta).toBe(esperado);
    expect(data.planId).toBe('plan-def');
    expect(data.pruebaTerminaAt).toBeUndefined();
  });
});
