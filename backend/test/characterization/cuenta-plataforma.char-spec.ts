import request from 'supertest';
import { bodyCheckout, postCheckout, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import {
  listaParaPublicar,
  LLAVE_PLATAFORMA,
  registrarYVerificar,
} from './registro-helpers';

// Plan, estado de cuenta y prueba gratis de cada negocio frente a Aelika (fase 1: solo se guardan) y su gestión por el operador
// de la plataforma (/platform/*, llave PLATFORM_ADMIN_KEY).
describe('Plan, estado de cuenta y prueba gratis', () => {
  const s = usarSuite();
  const anon = () => request(s.h.app.getHttpServer());
  const operador = (m: 'get' | 'post' | 'patch', url: string) => anon()[m](url).set('X-Platform-Key', LLAVE_PLATAFORMA);
  const tenant = () => s.h.prisma.tenant.findUniqueOrThrow({ where: { id: s.base.tenant.id } });
  const slug = () => s.base.tenant.slug;

  // La suite vacía todas las tablas en cada prueba: el plan por defecto y la configuración se siembran aquí.
  let planId: string;
  beforeEach(async () => {
    const plan = await s.h.prisma.planAelika.create({ data: { nombre: 'Plan Aelika', precioMensual: '499.00', porDefecto: true } });
    planId = plan.id;
  });

  const registrarB2c = async (nombre: string) => {
    const { accessToken: token } = await registrarYVerificar(s.h, {
      nombreNegocio: nombre,
      slug: nombre,
      nombreDueno: 'Dueña',
      email: `${nombre}@cuenta.test`,
      password: 'contrasena-larga-1234',
      giroNegocio: 'OTRO',
      tipoStorefront: 'RETAIL_B2C',
    });
    const t = await s.h.prisma.tenant.findUniqueOrThrow({ where: { slug: nombre } });
    return { t, token };
  };

  describe('negocios existentes', () => {
    it('un negocio creado sin indicar cuenta (existente, seed) es ACTIVA, sin fecha de fin y sigue operando igual', async () => {
      const t = await tenant();
      expect(t.estadoCuenta).toBe('ACTIVA');
      expect(t.pruebaTerminaAt).toBeNull();
      expect((await postCheckout(s.h, slug(), bodyCheckout(s.base))).status).toBe(201);
    });
  });

  describe('alta autoservicio de menudeo B2C', () => {
    it('nace en prueba SIN fecha (no se inicia al registrarse), con el plan por defecto', async () => {
      const { t } = await registrarB2c('tienda-uno');
      expect(t.estadoCuenta).toBe('EN_PRUEBA');
      expect(t.pruebaTerminaAt).toBeNull();
      expect(t.planId).toBe(planId);
    });

    it('al publicar por primera vez, la prueba dura 15 días; publicar otra vez no la mueve', async () => {
      const { t, token } = await registrarB2c('tienda-dos');
      const api = request(s.h.app.getHttpServer());
      await listaParaPublicar(s.h, 'tienda-dos');
      const publicar = () => api.post('/tenant/me/publicar').set('Authorization', `Bearer ${token}`);
      const primera = await publicar();
      expect(primera.status).toBe(200);
      const fin = new Date(primera.body.pruebaTerminaAt).getTime();
      const publicada = new Date(primera.body.publicadaAt).getTime();
      expect(fin - publicada).toBe(15 * 24 * 60 * 60 * 1000);
      expect(primera.body.estadoCuenta).toBe('EN_PRUEBA');

      const segunda = await publicar();
      expect(segunda.body).toEqual(primera.body);
      const cambios = await s.h.prisma.cuentaCambio.findMany({ where: { negocioId: t.id } });
      expect(cambios.filter((c) => c.campo === 'pruebaTerminaAt')).toHaveLength(1);
    });

    it('con la prueba apagada a nivel plataforma, publicar deja el negocio ACTIVA y sin fecha', async () => {
      expect((await operador('patch', '/platform/config').send({ pruebaActiva: false })).status).toBe(200);
      const { token } = await registrarB2c('tienda-tres');
      await listaParaPublicar(s.h, 'tienda-tres');
      const r = await request(s.h.app.getHttpServer()).post('/tenant/me/publicar').set('Authorization', `Bearer ${token}`);
      expect(r.body).toMatchObject({ estadoCuenta: 'ACTIVA', pruebaTerminaAt: null });
    });

    it('/auth/me, /tenant/me y /tenant/negocio muestran plan, estado, fin de prueba y los días configurados, a los tres roles', async () => {
      await s.h.prisma.tenant.update({ where: { id: s.base.tenant.id }, data: { planId } });
      const esperado = { plan: { nombre: 'Plan Aelika', precioMensual: '499' }, estado: 'ACTIVA', pruebaTerminaAt: null, pruebaActiva: true, pruebaDias: 15 };
      for (const rol of ['DUENO', 'GERENTE', 'OPERADOR'] as const) {
        const me = await apiRol(s.h, s.base, rol).get('/auth/me');
        expect(me.body.tenant.cuenta).toMatchObject({ ...esperado, plan: { nombre: 'Plan Aelika', precioMensual: expect.any(String) } });
      }
      expect((await apiRol(s.h, s.base, 'GERENTE').get('/tenant/negocio')).body.cuenta).toMatchObject({ estado: 'ACTIVA', pruebaDias: 15 });
      expect((await apiRol(s.h, s.base, 'DUENO').get('/tenant/me')).body.cuenta).toMatchObject({ estado: 'ACTIVA', pruebaDias: 15 });
    });
  });

  describe('permisos: solo el operador de la plataforma', () => {
    it('Admin, Gerente y Operador de un negocio no llegan a /platform (401: su JWT no es la llave)', async () => {
      for (const rol of ['DUENO', 'GERENTE', 'OPERADOR'] as const) {
        const api = apiRol(s.h, s.base, rol);
        expect((await api.get(`/platform/tenants/${slug()}`)).status).toBe(401);
        expect((await api.patch(`/platform/tenants/${slug()}/cuenta`).send({ estadoCuenta: 'PAUSADA' })).status).toBe(401);
        expect((await api.patch('/platform/config').send({ pruebaActiva: false })).status).toBe(401);
      }
      expect((await tenant()).estadoCuenta).toBe('ACTIVA');
    });

    it('un dueño no cambia su plan ni su estado por /tenant/me (el campo se descarta)', async () => {
      await apiRol(s.h, s.base, 'DUENO').patch('/tenant/me').send({ estadoCuenta: 'PAUSADA', planId: 'x', pruebaTerminaAt: '2030-01-01T00:00:00Z' });
      const t = await tenant();
      expect(t.estadoCuenta).toBe('ACTIVA');
      expect(t.pruebaTerminaAt).toBeNull();
    });

    it('sin la llave, o con una incorrecta, 401', async () => {
      expect((await anon().get('/platform/planes')).status).toBe(401);
      expect((await anon().get('/platform/planes').set('X-Platform-Key', 'otra-llave-que-no-es-la-correcta-123')).status).toBe(401);
    });
  });

  describe('gestión por el operador, con bitácora', () => {
    it('cambia estado y fecha de fin de prueba de cualquier negocio y deja valor anterior y nuevo', async () => {
      const r = await operador('patch', `/platform/tenants/${slug()}/cuenta`).send({ estadoCuenta: 'PAUSADA', pruebaTerminaAt: '2027-02-01T00:00:00.000Z' });
      expect(r.status).toBe(200);
      const t = await tenant();
      expect(t.estadoCuenta).toBe('PAUSADA');
      const cambios = await s.h.prisma.cuentaCambio.findMany({ where: { negocioId: t.id }, orderBy: { campo: 'asc' } });
      expect(cambios.map((c) => [c.campo, c.anterior, c.nuevo, c.actor])).toEqual([
        ['estadoCuenta', 'ACTIVA', 'PAUSADA', 'PLATAFORMA'],
        ['pruebaTerminaAt', null, '2027-02-01T00:00:00.000Z', 'PLATAFORMA'],
      ]);
      // Pausada solo guarda el dato: la tienda y el panel siguen funcionando en este cambio.
      expect((await postCheckout(s.h, slug(), bodyCheckout(s.base))).status).toBe(201);
      expect((await apiRol(s.h, s.base, 'DUENO').get('/products')).status).toBe(200);
    });

    it('edita el catálogo de planes (nombre y precio) y cambia el plan por defecto sin quedarse sin uno', async () => {
      const nuevo = await operador('post', '/platform/planes').send({ nombre: 'Aelika Pro', precioMensual: 799 });
      expect(nuevo.status).toBe(201);
      expect((await operador('patch', `/platform/planes/${planId}`).send({ porDefecto: false })).status).toBe(409);
      expect((await operador('patch', `/platform/planes/${nuevo.body.id}`).send({ porDefecto: true })).status).toBe(200);
      const planes = await s.h.prisma.planAelika.findMany();
      expect(planes.filter((p) => p.porDefecto).map((p) => p.nombre)).toEqual(['Aelika Pro']);
      const asignado = await operador('patch', `/platform/tenants/${slug()}/cuenta`).send({ planId: nuevo.body.id });
      expect(asignado.status).toBe(200);
    });

    it('un plan inactivo no se puede asignar', async () => {
      const otro = await operador('post', '/platform/planes').send({ nombre: 'Viejo', precioMensual: 100, activo: false });
      const r = await operador('patch', `/platform/tenants/${slug()}/cuenta`).send({ planId: otro.body.id });
      expect(r.status).toBe(409);
    });

    it('el interruptor de la prueba y sus cambios quedan registrados', async () => {
      await operador('patch', '/platform/config').send({ pruebaActiva: false, pruebaDias: 30 });
      const cambios = await s.h.prisma.cuentaCambio.findMany({ where: { entidad: 'CONFIG' }, orderBy: { campo: 'asc' } });
      expect(cambios.map((c) => [c.campo, c.anterior, c.nuevo])).toEqual([
        ['pruebaActiva', 'true', 'false'],
        ['pruebaDias', '15', '30'],
      ]);
    });
  });
});
