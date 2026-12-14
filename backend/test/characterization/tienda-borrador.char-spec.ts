import request from 'supertest';
import { bodyCheckout, postCheckout, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import { altaPorOperador, registrarYVerificar } from './registro-helpers';

// Estado de la tienda pública (Tenant.estadoTienda): borrador / publicada. Un negocio nuevo de menudeo B2C nace en borrador;
// todo lo demás (negocios existentes, seeds, B2B, hotel) es PUBLICADA.
describe('Tienda en borrador / publicada', () => {
  const s = usarSuite();
  const anon = () => request(s.h.app.getHttpServer());
  const slug = () => s.base.tenant.slug;
  const poner = (estadoTienda: 'BORRADOR' | 'PUBLICADA') =>
    s.h.prisma.tenant.update({ where: { id: s.base.tenant.id }, data: { estadoTienda } });
  const tenant = () => s.h.prisma.tenant.findUniqueOrThrow({ where: { id: s.base.tenant.id } });

  it('un negocio creado sin indicar estado (existente, seed o alta manual) nace PUBLICADA y sin fecha', async () => {
    const t = await tenant();
    expect(t.estadoTienda).toBe('PUBLICADA');
    expect(t.publicadaAt).toBeNull();
    expect((await anon().get(`/public/tenants/${slug()}`)).status).toBe(200);
  });

  describe('en borrador', () => {
    beforeEach(async () => {
      await poner('BORRADOR');
    });

    it('información, catálogo, puntos de envío y estado de pago responden 404 TIENDA_NO_DISPONIBLE', async () => {
      for (const ruta of ['', '/catalog', '/puntos-envio', '/orders/00000000-0000-4000-8000-000000000000/estado-pago']) {
        const r = await anon().get(`/public/tenants/${slug()}${ruta}`);
        expect([ruta, r.status, r.body.code]).toEqual([ruta, 404, 'TIENDA_NO_DISPONIBLE']);
      }
    });

    it('no crea pedidos ni clientes por el API público', async () => {
      const r = await postCheckout(s.h, slug(), bodyCheckout(s.base));
      expect(r.status).toBe(404);
      expect(r.body.code).toBe('TIENDA_NO_DISPONIBLE');
      expect(await s.h.prisma.order.count({ where: { tenantId: s.base.tenant.id } })).toBe(0);
      expect(await s.h.prisma.cliente.count({ where: { tenantId: s.base.tenant.id } })).toBe(0);
    });

    it('el alta pública de Lealtad tampoco crea clientes ni tarjetas', async () => {
      const r = await anon().post(`/public/lealtad/tenants/${slug()}/clientes`).send({ nombre: 'Lia', telefono: '5511110004' });
      expect([r.status, r.body.code]).toEqual([404, 'TIENDA_NO_DISPONIBLE']);
      expect(await s.h.prisma.cliente.count({ where: { tenantId: s.base.tenant.id } })).toBe(0);
      expect(await s.h.prisma.loyaltyCard.count({ where: { tenantId: s.base.tenant.id } })).toBe(0);
    });

    it('un slug inexistente conserva su 404 sin código', async () => {
      const r = await anon().get('/public/tenants/no-existe-jamas');
      expect(r.status).toBe(404);
      expect(r.body.code).toBeUndefined();
    });

    it('el bot sigue leyendo su configuración (bot-config no depende del estado)', async () => {
      const t = await tenant();
      const r = await anon().get('/internal/bot-config').set('X-Api-Key', t.botApiKey);
      expect(r.status).toBe(200);
    });

    it('el panel sigue operando y /auth/me y /tenant/negocio muestran el estado (Gerente incluido)', async () => {
      const dueno = apiRol(s.h, s.base, 'DUENO');
      expect((await dueno.get('/products')).status).toBe(200);
      const me = await apiRol(s.h, s.base, 'OPERADOR').get('/auth/me');
      expect(me.body.tenant).toMatchObject({ estadoTienda: 'BORRADOR', publicadaAt: null });
      const negocio = await apiRol(s.h, s.base, 'GERENTE').get('/tenant/negocio');
      expect(negocio.body).toMatchObject({ estadoTienda: 'BORRADOR', publicadaAt: null });
      const mine = await dueno.get('/tenant/me');
      expect(mine.body).toMatchObject({ estadoTienda: 'BORRADOR', publicadaAt: null });
    });

    it('solo el Admin publica (Gerente y Operador, 403) y la tienda sigue cerrada', async () => {
      for (const rol of ['GERENTE', 'OPERADOR'] as const) {
        expect((await apiRol(s.h, s.base, rol).post('/tenant/me/publicar')).status).toBe(403);
      }
      expect((await tenant()).estadoTienda).toBe('BORRADOR');
    });

    it('publicar abre la tienda tal como antes, sin exigir productos, horario ni canal; es idempotente y conserva la primera fecha', async () => {
      const dueno = apiRol(s.h, s.base, 'DUENO');
      const primera = await dueno.post('/tenant/me/publicar');
      expect(primera.status).toBe(200);
      expect(primera.body.estadoTienda).toBe('PUBLICADA');
      expect(primera.body.publicadaAt).toEqual(expect.any(String));

      const segunda = await dueno.post('/tenant/me/publicar');
      expect(segunda.status).toBe(200);
      expect(segunda.body).toEqual(primera.body);

      expect((await anon().get(`/public/tenants/${slug()}`)).status).toBe(200);
      expect((await anon().get(`/public/tenants/${slug()}/catalog`)).status).toBe(200);
      expect((await postCheckout(s.h, slug(), bodyCheckout(s.base))).status).toBe(201);
    });
  });

  it('publicar un negocio ya publicado de antes no cambia nada (publicadaAt sigue en null)', async () => {
    const r = await apiRol(s.h, s.base, 'DUENO').post('/tenant/me/publicar');
    expect(r.body).toEqual({ estadoTienda: 'PUBLICADA', publicadaAt: null, estadoCuenta: 'ACTIVA', pruebaTerminaAt: null });
  });

  describe('altas nuevas', () => {
    const datos = (tipoStorefront: string, nombre: string) => ({
      nombreNegocio: nombre,
      slug: nombre,
      nombreDueno: 'Dueña',
      email: `${nombre}@registro.test`,
      password: 'contrasena-larga-1234',
      giroNegocio: 'OTRO',
      tipoStorefront,
    });

    it('menudeo B2C nace en borrador y su liga pública responde «no disponible»', async () => {
      await registrarYVerificar(s.h, datos('RETAIL_B2C', 'tienda-nueva'));
      const t = await s.h.prisma.tenant.findUniqueOrThrow({ where: { slug: 'tienda-nueva' } });
      expect(t.estadoTienda).toBe('BORRADOR');
      expect(t.publicadaAt).toBeNull();
      const r = await anon().get('/public/tenants/tienda-nueva');
      expect([r.status, r.body.code]).toEqual([404, 'TIENDA_NO_DISPONIBLE']);
    });

    it('mayoreo y hotel nacen publicados', async () => {
      expect((await altaPorOperador(s.h, datos('RETAIL_B2B', 'mayoreo-nuevo'))).status).toBe(201);
      expect((await altaPorOperador(s.h, datos('HOTEL', 'hotel-nuevo'))).status).toBe(201);
      const ts = await s.h.prisma.tenant.findMany({ where: { slug: { in: ['mayoreo-nuevo', 'hotel-nuevo'] } } });
      expect(ts.map((t) => t.estadoTienda)).toEqual(['PUBLICADA', 'PUBLICADA']);
    });
  });
});
