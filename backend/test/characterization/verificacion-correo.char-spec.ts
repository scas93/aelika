import request from 'supertest';
import { usarSuite } from './helpers';
import {
  codigoEnviado,
  crearNegocio,
  cuentaVerificada,
  registrarYVerificar,
} from './registro-helpers';

// Alta autoservicio por pasos, sin enumeración y con límites, contra la app y la base reales (el almacén de Redis está en
// memoria y Resend sustituido).
describe('Alta autoservicio por pasos', () => {
  const s = usarSuite();
  const api = () => request(s.h.app.getHttpServer());
  const EMAIL = 'nueva@verificacion.test';
  const cuenta = (over: Record<string, unknown> = {}) => ({
    nombreDueno: 'Dueña',
    email: EMAIL,
    password: 'contrasena-larga-1234',
    ...over,
  });
  const negocio = (over: Record<string, unknown> = {}) => ({
    nombreNegocio: 'Tienda Verificada',
    slug: 'tienda-verificada',
    giroNegocio: 'RETAIL',
    ...over,
  });
  const completa = () => ({ ...cuenta(), ...negocio() });
  const login = (email: string, password = 'contrasena-larga-1234') =>
    api().post('/auth/login').send({ email, password });
  const conToken = (token: string, url: string) =>
    api().get(url).set('Authorization', `Bearer ${token}`);

  it('cada paso: pendiente, cuenta sin negocio (paso 3) y negocio creado', async () => {
    const r = await api().post('/auth/register').send(cuenta());
    expect(r.status).toBe(201);
    expect(r.body.accessToken).toBeUndefined();
    expect(await s.h.prisma.cuentaSinNegocio.count()).toBe(0);
    const intento = await login(EMAIL);
    expect([
      intento.status,
      intento.body.code,
      intento.body.registroId,
    ]).toEqual([403, 'CORREO_NO_VERIFICADO', r.body.registroId]);

    const v = await api()
      .post('/auth/verificar-correo')
      .send({
        registroId: r.body.registroId,
        codigo: codigoEnviado(s.h, EMAIL),
      });
    expect([v.status, v.body.alta]).toEqual([200, { paso: 3 }]);
    expect(
      await s.h.prisma.user.findUnique({ where: { email: EMAIL } }),
    ).toBeNull();
    expect(
      await s.h.prisma.tenant.count({ where: { slug: 'tienda-verificada' } }),
    ).toBe(0);
    expect((await conToken(v.body.accessToken, '/auth/me')).status).toBe(401);
    expect((await conToken(v.body.accessToken, '/products')).status).toBe(401);

    // Cierra la pestaña y vuelve a entrar: continúa en el paso 3.
    const regreso = await login('NUEVA@verificacion.test');
    expect([regreso.status, regreso.body.alta]).toEqual([201, { paso: 3 }]);
    expect(
      (await conToken(regreso.body.accessToken, '/auth/alta')).body,
    ).toEqual({ paso: 3, nombreDueno: 'Dueña', email: EMAIL });

    const creado = await crearNegocio(s.h, regreso.body.accessToken, negocio());
    expect(creado.status).toBe(201);
    const t = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { slug: 'tienda-verificada' },
    });
    expect([
      t.tipoStorefront,
      t.estadoTienda,
      t.estadoCuenta,
      t.pruebaTerminaAt,
      t.giroNegocio,
    ]).toEqual(['RETAIL_B2C', 'BORRADOR', 'EN_PRUEBA', null, 'RETAIL']);
    expect(await s.h.prisma.cuentaSinNegocio.count()).toBe(0);
    expect(
      (await conToken(creado.body.accessToken, '/auth/me')).body.tenant.slug,
    ).toBe('tienda-verificada');
    expect((await login(EMAIL)).body.alta).toBeUndefined();
    // La liga no se cambia después.
    await api()
      .patch('/tenant/me')
      .set('Authorization', `Bearer ${creado.body.accessToken}`)
      .send({ slug: 'otra' });
    expect(
      (await s.h.prisma.tenant.findUniqueOrThrow({ where: { id: t.id } })).slug,
    ).toBe('tienda-verificada');
  });

  it('carrera por una misma liga: uno gana y el otro elige otra sin perder su cuenta', async () => {
    const a = await cuentaVerificada(s.h, { email: 'a@verificacion.test' });
    const b = await cuentaVerificada(s.h, { email: 'b@verificacion.test' });
    const [ra, rb] = await Promise.all([
      crearNegocio(s.h, a, negocio()),
      crearNegocio(s.h, b, negocio()),
    ]);
    expect([ra.status, rb.status].sort()).toEqual([201, 409]);
    expect([ra, rb].find((r) => r.status === 409)!.body.code).toBe(
      'SLUG_OCUPADO',
    );
    expect(await s.h.prisma.cuentaSinNegocio.count()).toBe(1);
    const perdedor = ra.status === 409 ? a : b;
    expect(
      (await crearNegocio(s.h, perdedor, negocio({ slug: 'segunda-liga' })))
        .status,
    ).toBe(201);
  });

  it('un correo ya registrado recibe la misma respuesta, no se crea ni se pisa nada', async () => {
    await registrarYVerificar(s.h, completa());
    const antes = await s.h.prisma.user.findMany();
    s.h.fakes.codigos.reset(); // olvida la espera entre envíos del primer registro
    const r = await api()
      .post('/auth/register')
      .send(cuenta({ password: 'otra-contrasena-1' }));
    expect(r.status).toBe(201);
    expect(Object.keys(r.body).sort()).toEqual([
      'email',
      'reenviarEnSegundos',
      'registroId',
    ]);
    expect(await s.h.prisma.user.findMany()).toEqual(antes);
    expect(await s.h.prisma.cuentaSinNegocio.count()).toBe(0);
    expect((await login(EMAIL)).status).toBe(201);
  });

  it('giros no disponibles, liga reservada y correo desechable se rechazan', async () => {
    const token = await cuentaVerificada(s.h, { email: EMAIL });
    for (const over of [
      { giroNegocio: 'MAYORISTA' },
      { giroNegocio: 'GIMNASIO' },
      { giroNegocio: 'HOTEL' },
      { slug: 'admin' },
    ]) {
      expect((await crearNegocio(s.h, token, negocio(over))).status).toBe(400);
    }
    expect(
      (
        await api()
          .post('/auth/register')
          .send(cuenta({ email: 'x@mailinator.com' }))
      ).status,
    ).toBe(400);
    expect(
      (await api().get('/auth/slug-availability?slug=admin')).body,
    ).toEqual({ slug: 'admin', available: false, motivo: 'RESERVADO' });
    expect(
      (
        await api()
          .post('/platform/tenants')
          .send({ ...completa(), tipoStorefront: 'HOTEL' })
      ).status,
    ).toBe(401);
  });

  it('rebasar el límite de disponibilidad de liga da 429 con el tiempo de espera', async () => {
    let ultima = await api().get('/auth/slug-availability?slug=libre');
    for (let i = 0; i < 60; i++)
      ultima = await api().get('/auth/slug-availability?slug=libre');
    expect(ultima.status).toBe(429);
    expect(ultima.body.reintentarEnSegundos).toBeGreaterThan(0);
  });
});
