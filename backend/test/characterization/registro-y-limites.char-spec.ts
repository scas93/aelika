import request from 'supertest';
import type { Server } from 'http';
import { usarSuite } from './helpers';
import { cuentaVerificada, registrarYVerificar } from './registro-helpers';

// Interruptor del alta en el servidor (REGISTRO_ABIERTO) y límites de intentos por cuenta, nunca por IP.
describe('Registro cerrado por omisión y límites por cuenta', () => {
  const s = usarSuite();
  const antes = process.env.REGISTRO_ABIERTO;
  afterEach(() => {
    process.env.REGISTRO_ABIERTO = antes;
  });

  const api = () => request(s.h.app.getHttpServer() as Server);
  const PASS = 'contrasena-larga-1234';
  const UUID = '00000000-0000-4000-8000-000000000001';
  const login = (email: string, password: string, extra: object = {}) =>
    api()
      .post('/auth/login')
      .set('x-forwarded-for', '200.1.1.1')
      .send({ email, password, ...extra });
  const conteos = async () => [
    await s.h.prisma.tenant.count(),
    await s.h.prisma.user.count(),
    await s.h.prisma.cuentaSinNegocio.count(),
  ];

  const rutas = () => [
    api()
      .post('/auth/register')
      .send({ nombreDueno: 'Ana', email: 'nueva@x.mx', password: PASS }),
    api()
      .post('/auth/verificar-correo')
      .send({ registroId: UUID, codigo: '123456' }),
    api().post('/auth/reenviar-codigo').send({ registroId: UUID }),
    api().get('/auth/alta'),
    api().post('/auth/alta/negocio').send({}),
    api().get('/auth/slug-availability?slug=algo'),
  ];

  for (const valor of [undefined, 'false', '1']) {
    it(`con REGISTRO_ABIERTO=${valor}: todas las rutas del alta dan 403 y no se crea ni se envía nada`, async () => {
      if (valor === undefined) delete process.env.REGISTRO_ABIERTO;
      else process.env.REGISTRO_ABIERTO = valor;
      const previo = await conteos();
      for (const r of await Promise.all(rutas()))
        expect([r.status, r.body.code]).toEqual([403, 'REGISTRO_CERRADO']);
      expect(await conteos()).toEqual(previo);
      expect(s.h.fakes.correoEnviar).not.toHaveBeenCalled();
    });
  }

  it('cerrado: un token de alta emitido mientras estaba abierto ya no crea el negocio, y esa cuenta no entra', async () => {
    const token = await cuentaVerificada(s.h, { email: 'medias@x.mx' });
    delete process.env.REGISTRO_ABIERTO;
    const previo = await conteos();
    const r = await api()
      .post('/auth/alta/negocio')
      .set('Authorization', `Bearer ${token}`)
      .send({
        nombreNegocio: 'X',
        slug: 'equis-negocio',
        giroNegocio: 'RETAIL',
      });
    expect(r.status).toBe(403);
    expect((await login('medias@x.mx', PASS)).status).toBe(401);
    expect(await conteos()).toEqual(previo);
  });

  it('cerrado: los negocios que ya existen entran igual', async () => {
    await registrarYVerificar(s.h, {
      email: 'duena@x.mx',
      nombreNegocio: 'Negocio',
      slug: 'negocio-existente',
    });
    delete process.env.REGISTRO_ABIERTO;
    const r = await login('duena@x.mx', PASS);
    expect(r.status).toBe(201);
    expect(r.body.accessToken).toEqual(expect.any(String));
  });

  async function dosCuentas() {
    for (const n of ['ana', 'beto'])
      await registrarYVerificar(s.h, {
        email: `${n}@x.mx`,
        nombreNegocio: n,
        slug: `negocio-${n}`,
      });
  }

  it('desde la misma IP: fallar en una cuenta bloquea esa y no la otra; probar muchas cuentas tampoco gasta a nadie', async () => {
    await dosCuentas();
    for (let i = 0; i < 10; i++)
      expect((await login('ana@x.mx', 'mala')).status).toBe(401);
    const bloqueada = await login('ana@x.mx', PASS);
    expect([bloqueada.status, bloqueada.body.code]).toEqual([
      429,
      'DEMASIADOS_INTENTOS',
    ]);
    expect(bloqueada.body.message).toMatch(/con este correo/);
    for (let i = 0; i < 80; i++)
      expect((await login(`azar${i}@x.mx`, 'mala')).status).toBe(401);
    expect((await login('beto@x.mx', PASS)).status).toBe(201);
  });

  it('no delata si la cuenta existe: un correo inventado se bloquea igual y con el mismo mensaje', async () => {
    await dosCuentas();
    const hasta429 = async (email: string) => {
      for (let i = 0; i < 10; i++)
        expect((await login(email, 'mala')).body.message).toBe(
          await Promise.resolve('Credenciales inválidas'),
        );
      return (await login(email, 'mala')).body;
    };
    const real = await hasta429('ana@x.mx');
    const inventado = await hasta429('nadie@x.mx');
    expect(inventado).toEqual(real);
  });

  it('los aciertos no cuentan', async () => {
    await dosCuentas();
    for (let i = 0; i < 25; i++)
      expect((await login('ana@x.mx', PASS)).status).toBe(201);
  });

  it('un dispositivo que ya entró no queda fuera aunque otro falle con su correo; su propio tope sigue', async () => {
    await dosCuentas();
    const dispositivo = (await login('ana@x.mx', PASS)).body.dispositivo;
    for (let i = 0; i < 12; i++) await login('ana@x.mx', 'mala');
    expect((await login('ana@x.mx', PASS)).status).toBe(429);
    expect((await login('ana@x.mx', PASS, { dispositivo })).status).toBe(201);
    // Con la credencial de otra cuenta, o alterada, no hay trato aparte.
    const ajeno = (await login('beto@x.mx', PASS)).body.dispositivo;
    for (const d of [ajeno, `${dispositivo}x`])
      expect((await login('ana@x.mx', PASS, { dispositivo: d })).status).toBe(
        429,
      );
    for (let i = 0; i < 10; i++)
      expect((await login('ana@x.mx', 'mala', { dispositivo })).status).toBe(
        401,
      );
    expect((await login('ana@x.mx', PASS, { dispositivo })).status).toBe(429);
  });
});
