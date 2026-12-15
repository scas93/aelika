import request from 'supertest';
import { waitForCalls } from './harness';
import { apiRol } from './b2b-helpers';
import { bodyCheckout, postCheckout, usarSuite } from './helpers';
import { registrarYVerificar } from './registro-helpers';

/** Pasos 8 a 10 del alta: plan, revisar y publicar; «Mi liga y QR» y correo de bienvenida. */
describe('plan, publicación y bienvenida', () => {
  const s = usarSuite();
  const PANEL = 'http://localhost:3000';
  const anon = () => request(s.h.app.getHttpServer());

  const semana = (abierto: boolean) =>
    Object.fromEntries(
      [
        'lunes',
        'martes',
        'miercoles',
        'jueves',
        'viernes',
        'sabado',
        'domingo',
      ].map((d) => [
        d,
        abierto ? { abierto, apertura: '00:00', cierre: '23:59' } : { abierto },
      ]),
    );

  const bienvenidas = (email: string) =>
    s.h.fakes.correoEnviar.mock.calls.filter(
      (c) =>
        c[0] === email &&
        (c[1] as { asunto: string }).asunto === 'Tu tienda está lista',
    );

  /** Registro nuevo y pasos 4 a `hasta`, por sus endpoints reales. */
  async function alta(slug: string, hasta = 7) {
    const email = `${slug}@publicacion.test`;
    const sesion = await registrarYVerificar(s.h, {
      email,
      nombreDueno: 'Mariana López',
      nombreNegocio: 'La Espiga',
      slug,
    });
    const auth = { Authorization: `Bearer ${sesion.accessToken}` };
    const get = (url: string) => anon().get(url).set(auth);
    const put = (url: string, body: object) =>
      anon().put(url).set(auth).send(body);
    const post = (url: string) =>
      anon().post(url).set(auth).set('Origin', PANEL);
    if (hasta >= 4)
      await anon()
        .patch('/tenant/marca')
        .set(auth)
        .send({ colorMarca: 'TINTA', terminarPasoAlta: true })
        .expect(200);
    if (hasta >= 5)
      await put('/tenant/alta/venta', {
        horarioAtencion: semana(true),
        anticipacionPickupMinutos: 0,
        diasMaxAgendarPickup: 7,
      }).expect(200);
    if (hasta >= 6)
      await put('/tenant/alta/cobro', {
        aceptaEfectivo: true,
        aceptaTarjeta: false,
      }).expect(200);
    if (hasta >= 7)
      await put('/tenant/alta/avisos', {
        correo: true,
        correoDestino: email,
        telegram: false,
      }).expect(200);
    const tenant = () =>
      s.h.prisma.tenant.findUniqueOrThrow({ where: { slug } });
    const login = async () =>
      (
        await anon()
          .post('/auth/login')
          .send({ email, password: 'contrasena-larga-1234' })
      ).body as { pasoAlta?: number };
    return { email, auth, get, put, post, tenant, login, slug };
  }

  const nuevoPlan = (
    nombre: string,
    precio: number,
    activo = true,
    porDefecto = false,
  ) =>
    s.h.prisma.planAelika.create({
      data: { nombre, precioMensual: precio, activo, porDefecto },
    });

  // La suite vacía las tablas: se siembra el plan por defecto que en la base real pone la migración.
  beforeEach(async () => {
    if (!(await s.h.prisma.planAelika.count({ where: { porDefecto: true } })))
      await nuevoPlan('Básico', 299, true, true);
  });

  it('paso 8: lista solo planes activos, guarda la elección y el inicio de sesión regresa donde iba', async () => {
    const a = await alta('plan-uno');
    const plus = await nuevoPlan('Plus', 499);
    await nuevoPlan('Retirado', 10, false);
    expect((await a.login()).pasoAlta).toBe(8);
    const antes = (await a.get('/tenant/alta/plan').expect(200)).body;
    expect(antes.planes.map((p: { nombre: string }) => p.nombre)).not.toContain(
      'Retirado',
    );
    expect(antes.prueba.dias).toBe(15);
    const faltan = new Date(antes.prueba.termina).getTime() - Date.now();
    expect(Math.round(faltan / 86_400_000)).toBe(15);

    await a.put('/tenant/alta/plan', { planId: 'no-existe' }).expect(400);
    await a.put('/tenant/alta/plan', { planId: plus.id }).expect(200);
    await a.put('/tenant/alta/plan', { planId: plus.id }).expect(200);
    expect((await a.tenant()).planId).toBe(plus.id);
    expect((await a.tenant()).pasoAlta).toBe(9);
    expect((await a.login()).pasoAlta).toBe(9);
  });

  it('paso 9: el resumen sale de la base y el nombre se puede cambiar (también el remitente del correo)', async () => {
    const a = await alta('resumen');
    const r = (await a.get('/tenant/alta/revision').expect(200)).body;
    expect(r).toMatchObject({
      email: a.email,
      negocio: { nombre: 'La Espiga' },
      marca: { color: 'TINTA', logoUrl: null },
      venta: { anticipacionPickupMinutos: 0, diasMaxAgendarPickup: 7 },
      cobro: { efectivo: true, tarjeta: false },
      avisos: { correo: a.email, telegram: false, telegramConectado: false },
      faltan: [{ paso: 8, titulo: 'Tu plan' }],
      estadoTienda: 'BORRADOR',
    });
    expect(r.url).toMatch(/\/resumen$/);
    await anon()
      .patch('/tenant/alta/negocio')
      .set(a.auth)
      .send({ nombre: '  Panadería Nueva ' })
      .expect(200);
    const t = await a.tenant();
    expect(t.nombre).toBe('Panadería Nueva');
    expect(t.slug).toBe('resumen');
    const canal = await s.h.prisma.notificacionCanalConfig.findFirstOrThrow({
      where: { tenantId: t.id },
    });
    expect(canal.config).toMatchObject({ nombreRemitente: 'Panadería Nueva' });
  });

  it('publicar: falta un paso → 409 que lo nombra; completo, dos veces a la vez publica una, con una prueba y un correo', async () => {
    const a = await alta('publicar', 6);
    const rechazo = await a.post('/tenant/me/publicar').expect(409);
    expect(rechazo.body).toMatchObject({
      code: 'FALTAN_PASOS',
      faltan: [
        { paso: 7, titulo: 'Cómo te enteras' },
        { paso: 8, titulo: 'Tu plan' },
      ],
    });
    expect((await a.tenant()).estadoTienda).toBe('BORRADOR');
    await anon().get('/public/tenants/publicar').expect(404);

    await a
      .put('/tenant/alta/avisos', {
        correo: true,
        correoDestino: a.email,
        telegram: false,
      })
      .expect(200);
    const plan = (await a.get('/tenant/alta/plan')).body.planId as string;
    await a.put('/tenant/alta/plan', { planId: plan }).expect(200);

    s.h.fakes.correoEnviar.mockClear();
    const [uno, dos] = await Promise.all([
      a.post('/tenant/me/publicar'),
      a.post('/tenant/me/publicar'),
    ]);
    expect([uno.status, dos.status]).toEqual([200, 200]);
    const t = await a.tenant();
    expect(t.pasoAlta).toBeNull();
    const fin = t.pruebaTerminaAt!.getTime() - t.publicadaAt!.getTime();
    expect(fin).toBe(15 * 86_400_000);
    await a.post('/tenant/me/publicar').expect(200);
    expect((await a.tenant()).pruebaTerminaAt).toEqual(t.pruebaTerminaAt);

    await waitForCalls(s.h.fakes.correoEnviar);
    await new Promise((r) => setTimeout(r, 200));
    expect(bienvenidas(a.email)).toHaveLength(1);
    const { texto, html } = bienvenidas(a.email)[0][1] as {
      texto: string;
      html: string;
    };
    expect(texto).toContain('Tu tienda está lista, Mariana');
    expect(texto).toContain('/publicar');
    expect(texto).toContain('Tu prueba gratis dura 15 días y termina el');
    expect(html).toContain(`href="${PANEL}/dashboard"`);
    expect((await a.login()).pasoAlta).toBeUndefined();
    await anon().get('/public/tenants/publicar').expect(200);
    await a.put('/tenant/alta/plan', { planId: plan }).expect(409);
  });

  it('el fallo del correo no detiene la publicación', async () => {
    const a = await alta('sin-correo');
    const plan = (await a.get('/tenant/alta/plan')).body.planId as string;
    await a.put('/tenant/alta/plan', { planId: plan }).expect(200);
    s.h.fakes.correoEnviar.mockRejectedValueOnce(new Error('caído'));
    await a.post('/tenant/me/publicar').expect(200);
    expect((await a.tenant()).estadoTienda).toBe('PUBLICADA');
  });

  it('sin planes publicados el paso se completa y no se elige ninguno por accidente', async () => {
    await s.h.prisma.planAelika.updateMany({
      data: { activo: false, porDefecto: false },
    });
    const a = await alta('sin-planes');
    const p = (await a.get('/tenant/alta/plan')).body;
    expect(p).toMatchObject({ planes: [], planId: null });
    await a.put('/tenant/alta/plan', { planId: null }).expect(200);
    expect(await a.tenant()).toMatchObject({ planId: null, pasoAlta: 9 });
  });

  it('con la prueba apagada no se promete: ni en el paso 8 ni en el correo', async () => {
    const a = await alta('apagada');
    await s.h.prisma.plataformaConfig.upsert({
      where: { id: 'global' },
      create: { id: 'global', pruebaActiva: false },
      update: { pruebaActiva: false },
    });
    const p = (await a.get('/tenant/alta/plan')).body;
    expect(p.prueba).toBeNull();
    await a.put('/tenant/alta/plan', { planId: p.planId }).expect(200);
    s.h.fakes.correoEnviar.mockClear();
    await a.post('/tenant/me/publicar').expect(200);
    await waitForCalls(s.h.fakes.correoEnviar);
    expect((bienvenidas(a.email)[0][1] as { texto: string }).texto).not.toMatch(
      /prueba/i,
    );
    expect(await a.tenant()).toMatchObject({
      estadoCuenta: 'ACTIVA',
      pruebaTerminaAt: null,
    });
  });

  it('«Publicar después»: queda en borrador, ya no regresa al alta y se publica desde «Mi liga y QR»', async () => {
    const a = await alta('despues');
    const plan = (await a.get('/tenant/alta/plan')).body.planId as string;
    await a.put('/tenant/alta/plan', { planId: plan }).expect(200);
    await a.post('/tenant/alta/publicar-despues').expect(200);
    expect((await a.login()).pasoAlta).toBeUndefined();
    const liga = (await a.get('/tenant/tienda').expect(200)).body;
    expect(liga).toMatchObject({
      aplica: true,
      estadoTienda: 'BORRADOR',
      tieneProductos: false,
    });
    await anon().get('/public/tenants/despues').expect(404);
    await a.post('/tenant/me/publicar').expect(200);
    expect((await a.get('/tenant/tienda')).body.estadoTienda).toBe('PUBLICADA');
  });

  it('un negocio existente no cambia ni recibe correo, y nadie publica ni ve la tienda de otro', async () => {
    const dueno = apiRol(s.h, s.base, 'DUENO');
    const antes = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { id: s.base.tenant.id },
    });
    const liga = (await dueno.get('/tenant/tienda').expect(200)).body;
    expect(liga).toMatchObject({
      estadoTienda: 'PUBLICADA',
      slug: antes.slug,
    });
    s.h.fakes.correoEnviar.mockClear();
    await dueno.post('/tenant/me/publicar').expect(200);
    expect(
      await s.h.prisma.tenant.findUniqueOrThrow({
        where: { id: antes.id },
      }),
    ).toEqual(antes);
    await new Promise((r) => setTimeout(r, 200));
    expect(s.h.fakes.correoEnviar).not.toHaveBeenCalled();

    const ajeno = await alta('ajeno', 4);
    expect((await ajeno.get('/tenant/tienda')).body.slug).toBe('ajeno');
    await ajeno.post('/tenant/me/publicar').expect(409);
    await apiRol(s.h, s.base, 'GERENTE')
      .get('/tenant/alta/revision')
      .expect(403);
    await apiRol(s.h, s.base, 'GERENTE')
      .post('/tenant/me/publicar')
      .expect(403);
  });

  it('registro nuevo del paso 1 al 10: el canal de correo queda encendido y el primer pedido avisa', async () => {
    const a = await alta('punta-a-punta');
    const plan = (await a.get('/tenant/alta/plan')).body.planId as string;
    await a.put('/tenant/alta/plan', { planId: plan }).expect(200);
    await a.post('/tenant/me/publicar').expect(200);
    const t = await a.tenant();
    const categoria = await s.h.prisma.category.create({
      data: { tenantId: t.id, nombre: 'Pan' },
    });
    const producto = await s.h.prisma.product.create({
      data: {
        tenantId: t.id,
        categoryId: categoria.id,
        nombre: 'Concha',
        precio: 20,
      },
    });
    s.h.fakes.queueAdd.mockClear();
    await postCheckout(
      s.h,
      a.slug,
      bodyCheckout(s.base, {
        items: [{ productId: producto.id, cantidad: 1 }],
      }),
    ).expect(201);
    await waitForCalls(s.h.fakes.queueAdd);
    const canales = await s.h.prisma.notificacionCanalConfig.findMany({
      where: { tenantId: t.id },
      include: { eventos: true },
    });
    expect(canales).toHaveLength(1);
    expect(canales[0]).toMatchObject({
      tipo: 'CORREO',
      activo: true,
      config: { correoDestino: a.email, nombreRemitente: 'La Espiga' },
    });
    expect(canales[0].eventos).toMatchObject([
      { evento: 'PEDIDO_RECIBIDO', audiencia: 'NEGOCIO', activo: true },
    ]);
  });
});
