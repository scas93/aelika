import { Logger } from '@nestjs/common';
import request from 'supertest';
import type { Server } from 'http';
import { tokenFor } from './auth';
import { auth, usarSuite } from './helpers';

// Gimnasio, etapa 4b (docs/gimnasio.md, «Pedir un paquete»): pedir, caducar, cambiar, cancelar, confirmar y descartar.
// El reloj está fijo en el miércoles 2026-09-30, 10:00 de Ciudad de México.
describe('Gimnasio · solicitudes de paquete', () => {
  const s = usarSuite();
  const HOY = '2026-09-30';
  const TEL = '5512345678';
  let codigos: { telefono: string; codigo: string; linea: string }[] = [];
  let espia: jest.SpyInstance;
  const entorno = { ...process.env };

  beforeEach(() => {
    process.env.GIMNASIO_CODIGO_EN_LOG = 'true';
    codigos = [];
    espia = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation((m: unknown) => {
        const r =
          /\[GIMNASIO_CODIGO\] .*telefono=\*\*\*(\d{4}) codigo=(\d{6})/.exec(
            String(m),
          );
        if (r) codigos.push({ telefono: r[1], codigo: r[2], linea: String(m) });
      });
  });
  afterEach(() => {
    espia.mockRestore();
    process.env = { ...entorno };
  });

  const anon = () => request(s.h.app.getHttpServer() as Server);
  const avanzar = (segundos: number) =>
    jest.setSystemTime(new Date(Date.now() + segundos * 1000));

  async function gimnasio(slug = 'gym-tienda', publicada = true) {
    const tenant = await s.h.prisma.tenant.create({
      data: {
        slug,
        nombre: 'Gym Tienda',
        tipoStorefront: 'GIMNASIO',
        botApiKey: `llave-${slug}`,
        estadoTienda: publicada ? 'PUBLICADA' : 'BORRADOR',
      },
    });
    const dueno = await s.h.prisma.user.create({
      data: {
        tenantId: tenant.id,
        nombre: 'Dueña Secreta',
        email: `d@${slug}.test`,
        passwordHash: 'x',
        rol: 'DUENO',
      },
    });
    const panel = () => auth(s.h, tokenFor(s.h.jwt, dueno, tenant.id, 'DUENO'));
    const disciplina = await s.h.prisma.disciplina.create({
      data: { tenantId: tenant.id, nombre: 'TRX' },
    });
    const base = `/public/gimnasio/${slug}`;
    return { tenant, dueno, panel, disciplina, base };
  }
  type Gym = Awaited<ReturnType<typeof gimnasio>>;

  const post = (g: Gym, ruta: string, cuerpo: object = {}, cookie = '') =>
    anon()
      .post(`${g.base}${ruta}`)
      .set('x-gimnasio-request', '1')
      .set('Cookie', cookie)
      .send(cuerpo);
  const get = (g: Gym, ruta: string, cookie = '') =>
    anon().get(`${g.base}${ruta}`).set('Cookie', cookie);
  const cookieDe = (res: request.Response) =>
    [res.headers['set-cookie']]
      .flat()
      .filter(Boolean)
      .map((c) => c.split(';')[0])
      .filter((c) => !c.endsWith('='))
      .join('; ');

  const pedir = (g: Gym, telefono = TEL) =>
    post(g, '/acceso/pedir-codigo', { telefono });
  const ultimoCodigo = () => codigos.at(-1)!.codigo;
  const verificar = (g: Gym, codigo: string, telefono = TEL) =>
    post(g, '/acceso/verificar', { telefono, codigo });

  /** Entra con un número nuevo: código → registro. Devuelve la cookie de sesión. */
  async function registrar(g: Gym, telefono = TEL, nombre = 'Ana Pérez') {
    expect((await pedir(g, telefono)).status).toBe(200);
    const v = await verificar(g, ultimoCodigo(), telefono);
    expect(v.body.paso).toBe('REGISTRAR');
    const r = await post(
      g,
      '/acceso/registro',
      { nombre, acepta: true },
      cookieDe(v),
    );
    expect(r.status).toBe(200);
    return cookieDe(r);
  }

  async function paquete(g: Gym, extra: Record<string, unknown> = {}) {
    const p = await g.panel().post('/gimnasio/paquetes', {
      nombre: 'Paquete 8',
      clases: 8,
      precio: 890,
      aceptaTarjeta: true,
      aceptaEfectivo: true,
      limitePorPersona: null,
      visible: true,
      masElegido: false,
      ...extra,
    });
    expect(p.status).toBe(201);
    return p.body as { id: string; precio: string };
  }
  type Paq = Awaited<ReturnType<typeof paquete>>;

  let n = 0;
  const llave = () => `llave-solicitud-${++n}`;
  const solicitar = (
    g: Gym,
    cookie: string,
    p: Paq,
    extra: Record<string, unknown> = {},
  ) =>
    post(
      g,
      '/yo/solicitudes',
      { paqueteId: p.id, precio: '890.00', llave: llave(), ...extra },
      cookie,
    );
  const yo = async (g: Gym, cookie: string) =>
    (await get(g, '/yo', cookie)).body;
  const socioDe = (g: Gym, telefono = TEL) =>
    s.h.prisma.socioGimnasio.findFirstOrThrow({
      where: { tenantId: g.tenant.id, telefono },
    });
  const pendientes = async (g: Gym) =>
    (await g.panel().get('/gimnasio/solicitudes')).body as {
      id: string;
      caduca: string | null;
      seActiva: string | null;
      impedimento: string | null;
    }[];
  const confirmar = (g: Gym, id: string) =>
    g.panel().post(`/gimnasio/solicitudes/${id}/confirmar`, {});
  const compras = (g: Gym) =>
    s.h.prisma.compraPaquete.findMany({ where: { tenantId: g.tenant.id } });
  const vender = async (g: Gym, p: Paq, extra: Record<string, unknown> = {}) =>
    g.panel().post('/gimnasio/compras', {
      paqueteId: p.id,
      socioId: (await socioDe(g)).id,
      llave: llave(),
      ...extra,
    });
  const operador = async (g: Gym, rol: 'OPERADOR' | 'GERENTE') => {
    const u = await s.h.prisma.user.create({
      data: {
        tenantId: g.tenant.id,
        nombre: `Persona ${rol}`,
        email: `${rol}@${g.tenant.slug}.test`,
        passwordHash: 'x',
        rol,
      },
    });
    return { u, api: auth(s.h, tokenFor(s.h.jwt, u, g.tenant.id, rol)) };
  };

  it('pedir no es comprar; una sola pendiente por socio y el doble clic no crea dos', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12', precio: 890 });
    const cookie = await registrar(g);
    const cuerpo = {
      paqueteId: p.id,
      precio: '890.00',
      llave: 'doble-clic-0001',
    };
    const [a, b] = await Promise.all([
      post(g, '/yo/solicitudes', cuerpo, cookie),
      post(g, '/yo/solicitudes', cuerpo, cookie),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).toBe(b.body.id);
    const segunda = await solicitar(g, cookie, otro);
    expect([segunda.status, segunda.body.code]).toEqual([
      409,
      'SOLICITUD_PENDIENTE',
    ]);
    expect(segunda.body.solicitud.id).toBe(a.body.id);
    expect(await s.h.prisma.solicitudPaquete.count()).toBe(1);
    expect(await compras(g)).toHaveLength(0);
    const visto = await yo(g, cookie);
    expect(visto.solicitud).toMatchObject({
      estado: 'PENDIENTE',
      pidioEl: HOY,
      pagarAntesDel: '2026-10-02',
    });
    expect([visto.paquete, visto.puedeReservar]).toEqual([null, false]);
  });

  it('dos pedidos distintos a la vez dejan una sola pendiente', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12' });
    const cookie = await registrar(g);
    const r = await Promise.all([
      solicitar(g, cookie, p),
      solicitar(g, cookie, otro),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
    expect(await s.h.prisma.solicitudPaquete.count()).toBe(1);
  });

  it('solo se piden paquetes visibles con efectivo, nunca la prueba, y al precio que se vio', async () => {
    const g = await gimnasio();
    const cookie = await registrar(g);
    const oculto = await paquete(g, { nombre: 'Oculto', visible: false });
    const tarjeta = await paquete(g, {
      nombre: 'Tarjeta',
      aceptaEfectivo: false,
    });
    const prueba = await s.h.prisma.paquete.create({
      data: {
        tenantId: g.tenant.id,
        nombre: 'Prueba',
        clases: 1,
        precio: 890,
        aceptaTarjeta: true,
        aceptaEfectivo: true,
        esPrueba: true,
        orden: 9,
      },
    });
    for (const id of [oculto.id, tarjeta.id, prueba.id])
      expect(
        (await solicitar(g, cookie, { id, precio: '890.00' })).status,
      ).toBe(404);
    const p = await paquete(g);
    const viejo = await solicitar(g, cookie, p, { precio: '100.00' });
    expect([viejo.status, viejo.body.code]).toEqual([409, 'PRECIO_CAMBIO']);
    expect(await s.h.prisma.solicitudPaquete.count()).toBe(0);
  });

  it('el precio queda fijo aunque el paquete cambie y se oculte; confirmar activa y deja quién fue', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await registrar(g);
    const id = (await solicitar(g, cookie, p)).body.id as string;
    await s.h.prisma.paquete.update({
      where: { id: p.id },
      data: { precio: 999, visible: false, aceptaEfectivo: false, clases: 20 },
    });
    avanzar(86_400);
    const { u, api } = await operador(g, 'OPERADOR');
    expect((await api.get('/gimnasio/solicitudes')).body).toEqual([
      expect.objectContaining({
        id,
        precio: '890.00',
        seActiva: 'HOY',
        impedimento: null,
        caduca: 'MANANA',
      }),
    ]);
    expect((await api.get('/gimnasio/solicitudes/resumen')).body).toEqual({
      pendientes: 1,
    });
    const r = await api.post(`/gimnasio/solicitudes/${id}/confirmar`, {});
    expect(r.status).toBe(201);
    expect(r.body.compra).toMatchObject({
      precio: '890.00',
      clasesTotales: 8,
      inicioDia: '2026-10-01',
      confirmadaPor: 'Persona OPERADOR',
    });
    const fila = await s.h.prisma.solicitudPaquete.findUniqueOrThrow({
      where: { id },
    });
    expect([fila.estado, fila.resueltaPorId, fila.pendienteDe]).toEqual([
      'CONFIRMADA',
      u.id,
      null,
    ]);
    expect((await yo(g, cookie)).solicitud).toBeNull();
    expect(await pendientes(g)).toEqual([]);
  });

  it('dos confirmaciones al mismo tiempo activan el paquete una sola vez', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await registrar(g);
    const id = (await solicitar(g, cookie, p)).body.id as string;
    const gerente = await operador(g, 'GERENTE');
    const r = await Promise.all([
      confirmar(g, id),
      gerente.api.post(`/gimnasio/solicitudes/${id}/confirmar`, {}),
      confirmar(g, id),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409]);
    expect(await compras(g)).toHaveLength(1);
  });

  it('caduca al final del día 3: deja de salir, se conserva y se puede pedir de nuevo', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await registrar(g);
    const id = (await solicitar(g, cookie, p)).body.id as string;
    // 2026-10-02 23:59 (día 3).
    jest.setSystemTime(new Date('2026-10-03T05:59:00.000Z'));
    expect((await pendientes(g))[0]).toMatchObject({ id, caduca: 'HOY' });
    expect((await yo(g, cookie)).solicitud.estado).toBe('PENDIENTE');
    avanzar(120);
    expect(await pendientes(g)).toEqual([]);
    expect((await yo(g, cookie)).solicitud).toMatchObject({
      id,
      estado: 'CADUCADA',
      pagarAntesDel: '2026-10-02',
    });
    const tarde = await confirmar(g, id);
    expect([tarde.status, tarde.body.message]).toEqual([
      409,
      expect.stringContaining('caducó'),
    ]);
    const nueva = await solicitar(g, cookie, p);
    expect(nueva.status).toBe(201);
    expect(nueva.body.pagarAntesDel).toBe('2026-10-05');
    const filas = await s.h.prisma.solicitudPaquete.findMany({
      orderBy: { creadaAt: 'asc' },
    });
    expect(filas.map((f) => [f.estado, f.pendienteDe !== null])).toEqual([
      ['PENDIENTE', false],
      ['PENDIENTE', true],
    ]);
  });

  it('cambiar de paquete reemplaza la solicitud y conserva la fecha límite; cancelar libera el lugar', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12' });
    const cookie = await registrar(g);
    const id = (await solicitar(g, cookie, p)).body.id as string;
    avanzar(86_400);
    const cambio = await solicitar(g, cookie, otro, { reemplaza: id });
    expect(cambio.status).toBe(201);
    expect(cambio.body).toMatchObject({
      paquete: 'Paquete 12',
      pagarAntesDel: '2026-10-02',
    });
    const ruta = `/yo/solicitudes/${cambio.body.id}/cancelar`;
    const r = await Promise.all([
      post(g, ruta, {}, cookie),
      post(g, ruta, {}, cookie),
    ]);
    expect(r.map((x) => x.status)).toEqual([200, 200]);
    expect((await yo(g, cookie)).solicitud).toBeNull();
    expect((await solicitar(g, cookie, p)).status).toBe(201);
  });

  it('cola llena y límite por persona se revisan al pedir y otra vez al confirmar', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const limitado = await paquete(g, {
      nombre: 'Una vez',
      limitePorPersona: 1,
    });
    const cookie = await registrar(g);
    const id = (await solicitar(g, cookie, limitado)).body.id as string;
    // Mientras tanto se le agota el límite.
    await s.h.prisma.compraPaquete.create({
      data: {
        tenantId: g.tenant.id,
        socioId: (await socioDe(g)).id,
        paqueteId: limitado.id,
        llave: 'previa-0001',
        nombrePaquete: 'Una vez',
        precio: 890,
        clasesTotales: 8,
        vigenciaDias: 30,
        estado: 'ANULADA',
        confirmadaPorId: g.dueno.id,
      },
    });
    expect((await pendientes(g))[0].impedimento).toMatch(/límite/);
    const r = await confirmar(g, id);
    expect([r.status, r.body.code]).toEqual([409, 'LIMITE_POR_PERSONA']);
    await post(g, `/yo/solicitudes/${id}/cancelar`, {}, cookie);
    const alPedir = await solicitar(g, cookie, limitado);
    expect([alPedir.status, alPedir.body.message]).toEqual([
      409,
      '«Una vez» tiene un límite de 1 compra por persona y ya lo alcanzaste.',
    ]);

    // Cola: con uno activo se puede pedir; con activo y cola, no.
    expect((await vender(g, p)).status).toBe(201);
    const enCola = (await solicitar(g, cookie, p)).body.id as string;
    expect((await pendientes(g))[0].seActiva).toBe('COLA');
    expect((await yo(g, cookie)).puedeReservar).toBe(true);
    // Recepción le vende otro (queda en cola) viendo la solicitud: el mismo paquete es confirmarla.
    const misma = await vender(g, p, { solicitudId: enCola });
    expect(misma.status).toBe(201);
    const lleno = await solicitar(g, cookie, p);
    expect([lleno.status, lleno.body.code]).toEqual([409, 'COLA_LLENA']);
    expect(await compras(g)).toHaveLength(3);
  });

  it('en recepción: hay que ver la pendiente; el mismo paquete la confirma y otro la descarta', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12' });
    const cookie = await registrar(g);
    const id = (await solicitar(g, cookie, p)).body.id as string;
    const sinVer = await vender(g, otro);
    expect([sinVer.status, sinVer.body.code]).toEqual([
      409,
      'SOLICITUD_PENDIENTE',
    ]);
    expect(sinVer.body.solicitud.id).toBe(id);
    expect(await compras(g)).toHaveLength(0);
    expect((await vender(g, otro, { solicitudId: id })).status).toBe(201);
    const fila = await s.h.prisma.solicitudPaquete.findUniqueOrThrow({
      where: { id },
    });
    expect([fila.estado, fila.compraId]).toEqual(['DESCARTADA', null]);
    const vieja = await vender(g, p, { solicitudId: id });
    expect([vieja.status, vieja.body.code]).toEqual([409, 'SOLICITUD_CAMBIO']);

    // El mismo paquete, con el precio ya cambiado: se confirma al precio que vio.
    const nueva = (await solicitar(g, cookie, p)).body.id as string;
    await s.h.prisma.paquete.update({
      where: { id: p.id },
      data: { precio: 999 },
    });
    const venta = await vender(g, p, { solicitudId: nueva });
    expect(venta.status).toBe(201);
    expect(venta.body.compra.precio).toBe('890.00');
    expect(
      (
        await s.h.prisma.solicitudPaquete.findUniqueOrThrow({
          where: { id: nueva },
        })
      ).estado,
    ).toBe('CONFIRMADA');
  });

  it('descartar guarda el motivo opcional y no toca saldos', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await registrar(g);
    const id = (await solicitar(g, cookie, p)).body.id as string;
    const { api } = await operador(g, 'OPERADOR');
    const r = await api.post(`/gimnasio/solicitudes/${id}/descartar`, {
      motivo: '  No vino  ',
    });
    expect(r.status).toBe(201);
    const fila = await s.h.prisma.solicitudPaquete.findUniqueOrThrow({
      where: { id },
    });
    expect([fila.estado, fila.motivo]).toEqual(['DESCARTADA', 'No vino']);
    expect(await compras(g)).toHaveLength(0);
    expect((await yo(g, cookie)).solicitud).toBeNull();
    expect((await confirmar(g, id)).status).toBe(409);
    const sinMotivo = (await solicitar(g, cookie, p)).body.id as string;
    expect(
      (await api.post(`/gimnasio/solicitudes/${sinMotivo}/descartar`, {}))
        .status,
    ).toBe(201);
  });

  it('nadie ve ni toca solicitudes ajenas, ni de otro gimnasio', async () => {
    const g = await gimnasio();
    const h = await gimnasio('gym-otro');
    const p = await paquete(g);
    const ana = await registrar(g);
    const beto = await registrar(g, '5587654321', 'Beto Ruiz');
    const id = (await solicitar(g, ana, p)).body.id as string;
    expect(
      (await post(g, `/yo/solicitudes/${id}/cancelar`, {}, beto)).status,
    ).toBe(404);
    const cambio = await solicitar(g, beto, p, { reemplaza: id });
    expect(cambio.status).toBe(409);
    expect((await yo(g, beto)).solicitud).toBeNull();
    expect(await pendientes(h)).toEqual([]);
    expect((await confirmar(h, id)).status).toBe(404);
    expect(
      (await h.panel().post(`/gimnasio/solicitudes/${id}/descartar`, {}))
        .status,
    ).toBe(404);
    expect((await anon().get('/gimnasio/solicitudes')).status).toBe(401);
    expect(
      (
        await post(g, '/yo/solicitudes', {
          paqueteId: p.id,
          precio: '890.00',
          llave: llave(),
        })
      ).status,
    ).toBe(401);
    expect((await pendientes(g))[0].id).toBe(id);
  });

  it('menudeo, mayoreo y hotel no tienen solicitudes', async () => {
    for (const tipo of ['RETAIL_B2C', 'RETAIL_B2B', 'HOTEL'] as const) {
      await s.h.prisma.tenant.update({
        where: { id: s.base.tenant.id },
        data: { tipoStorefront: tipo },
      });
      const api = auth(
        s.h,
        tokenFor(s.h.jwt, s.base.dueno, s.base.tenant.id, 'DUENO'),
      );
      expect((await api.get('/gimnasio/solicitudes')).status).toBe(403);
      expect((await api.get('/gimnasio/solicitudes/resumen')).status).toBe(403);
      expect(
        (
          await anon()
            .post(`/public/gimnasio/${s.base.tenant.slug}/yo/solicitudes`)
            .set('x-gimnasio-request', '1')
            .send({})
        ).status,
      ).toBe(404);
    }
  });
});
