import { Logger } from '@nestjs/common';
import request from 'supertest';
import type { Server } from 'http';
import { tokenFor } from './auth';
import { auth, usarSuite } from './helpers';
import { instanteEnMexico } from '../../src/common/horario';

// Gimnasio, etapa 4a (docs/gimnasio.md, «Tienda del socio»): publicar, acceso por código, sesión, reservar y cancelar.
// El reloj está fijo en el miércoles 2026-09-30, 10:00 de Ciudad de México.
describe('Gimnasio · tienda del socio', () => {
  const s = usarSuite();
  const HOY = '2026-09-30';
  const TEL = '5512345678';
  const LLAVE_PLATAFORMA = 'llave-de-plataforma-de-pruebas-1234567890';
  let codigos: { telefono: string; codigo: string; linea: string }[] = [];
  let espia: jest.SpyInstance;
  const entorno = { ...process.env };

  beforeEach(() => {
    process.env.GIMNASIO_CODIGO_EN_LOG = 'true';
    process.env.PLATFORM_ADMIN_KEY = LLAVE_PLATAFORMA;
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

  const clase = (g: Gym, fecha: string, hora = '18:00', cupo = 10) =>
    s.h.prisma.clase.create({
      data: {
        tenantId: g.tenant.id,
        disciplinaId: g.disciplina.id,
        inicio: instanteEnMexico(fecha, hora),
        duracionMinutos: 50,
        cupo,
        instructor: 'Diego',
      },
    });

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
  const otroCodigo = (c: string) => (c === '000000' ? '111111' : '000000');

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

  async function venderPaquete(
    g: Gym,
    telefono = TEL,
    extra: Record<string, unknown> = {},
  ) {
    const socio = await s.h.prisma.socioGimnasio.findFirstOrThrow({
      where: { tenantId: g.tenant.id, telefono },
    });
    const p = await g.panel().post('/gimnasio/paquetes', {
      nombre: `Paquete de ${telefono.slice(-2)}`,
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
    const c = await g.panel().post('/gimnasio/compras', {
      paqueteId: p.body.id,
      socioId: socio.id,
      llave: `venta-${telefono}`,
    });
    expect(c.status).toBe(201);
    return socio.id;
  }

  describe('publicar', () => {
    const operador = (slug: string) =>
      anon()
        .post(`/platform/tenants/${slug}/publicar`)
        .set('X-Platform-Key', LLAVE_PLATAFORMA);

    it('solo el operador de la plataforma publica un gimnasio, sin arrancar la prueba gratis, y repetirlo no cambia nada', async () => {
      const g = await gimnasio('gym-borrador', false);
      expect((await get(g, '')).body.code).toBe('TIENDA_NO_DISPONIBLE');
      expect((await g.panel().post('/tenant/me/publicar', {})).status).toBe(
        403,
      );
      expect(
        (await anon().post('/platform/tenants/gym-borrador/publicar')).status,
      ).toBe(401);

      const antes = await s.h.prisma.tenant.findUniqueOrThrow({
        where: { id: g.tenant.id },
      });
      expect((await operador('gym-borrador')).status).toBe(201);
      const despues = await s.h.prisma.tenant.findUniqueOrThrow({
        where: { id: g.tenant.id },
      });
      expect(despues.estadoTienda).toBe('PUBLICADA');
      expect([
        despues.pruebaTerminaAt,
        despues.estadoCuenta,
        despues.planId,
      ]).toEqual([antes.pruebaTerminaAt, antes.estadoCuenta, antes.planId]);
      avanzar(3600);
      expect((await operador('gym-borrador')).status).toBe(201);
      const otra = await s.h.prisma.tenant.findUniqueOrThrow({
        where: { id: g.tenant.id },
      });
      expect(otra.publicadaAt).toEqual(despues.publicadaAt);
      expect((await get(g, '')).status).toBe(200);
    });

    it('no publica menudeo, mayoreo ni hotel, y la tienda de gimnasio no existe para ellos', async () => {
      for (const tipo of ['RETAIL_B2C', 'RETAIL_B2B', 'HOTEL'] as const) {
        await s.h.prisma.tenant.update({
          where: { id: s.base.tenant.id },
          data: { tipoStorefront: tipo },
        });
        expect((await operador(s.base.tenant.slug)).status).toBe(409);
        const base = `/public/gimnasio/${s.base.tenant.slug}`;
        expect((await anon().get(base)).status).toBe(404);
        expect((await anon().get(`${base}/horario`)).status).toBe(404);
        const r = await anon()
          .post(`${base}/acceso/pedir-codigo`)
          .set('x-gimnasio-request', '1')
          .send({ telefono: TEL });
        expect(r.status).toBe(404);
        const info = await anon().get(`/public/tenants/${s.base.tenant.slug}`);
        expect([tipo, info.status, info.body.tipoStorefront]).toEqual([
          tipo,
          200,
          tipo,
        ]);
      }
    });

    it('un gimnasio publicado sigue fuera de las rutas de comercio; su 404 solo dice el tipo para mandarlo a su tienda', async () => {
      const g = await gimnasio();
      const info = await anon().get(`/public/tenants/${g.tenant.slug}`);
      expect([info.status, info.body.tipoStorefront]).toEqual([
        404,
        'GIMNASIO',
      ]);
      expect(
        (await anon().get(`/public/tenants/${g.tenant.slug}/catalog`)).status,
      ).toBe(404);
      expect(
        (await anon().post(`/public/tenants/${g.tenant.slug}/orders`).send({}))
          .status,
      ).toBe(404);
    });
  });

  describe('visitante', () => {
    it('ve 8 días de horario con lugares e instructor y los paquetes en efectivo, nunca nombres ni la clase de prueba', async () => {
      const g = await gimnasio();
      await clase(g, HOY, '18:00', 5);
      await clase(g, '2026-10-07', '23:30');
      await clase(g, '2026-10-08', '07:00');
      const base = {
        aceptaTarjeta: false,
        limitePorPersona: null,
        masElegido: false,
        precio: 100,
        orden: 1,
      };
      for (const [nombre, extra] of [
        ['Visible', { aceptaEfectivo: true, visible: true }],
        ['Oculto', { aceptaEfectivo: true, visible: false }],
        [
          'Solo tarjeta',
          { aceptaEfectivo: false, aceptaTarjeta: true, visible: true },
        ],
        ['Prueba', { aceptaEfectivo: true, visible: true, esPrueba: true }],
      ] as const)
        await s.h.prisma.paquete.create({
          data: {
            tenantId: g.tenant.id,
            nombre,
            clases: 1,
            vigenciaDias: 30,
            ...base,
            ...extra,
          },
        });
      await registrar(g);
      const socioId = await venderPaquete(g);
      const hoy = await s.h.prisma.clase.findFirstOrThrow({
        where: { tenantId: g.tenant.id },
        orderBy: { inicio: 'asc' },
      });
      await g.panel().post('/gimnasio/reservaciones', {
        socioId,
        claseId: hoy.id,
        llave: 'panel-llave-1',
      });

      const h = await get(g, '/horario');
      expect([h.body.hoy, h.body.hasta]).toEqual([HOY, '2026-10-07']);
      expect(h.body.clases.map((c: { fecha: string }) => c.fecha)).toEqual([
        HOY,
        '2026-10-07',
      ]);
      expect(h.body.clases[0]).toMatchObject({
        disponibles: 4,
        instructor: 'Diego',
        disciplina: 'TRX',
      });
      const paquetes = await get(g, '/paquetes');
      expect(
        paquetes.body.map((p: { nombre: string }) => p.nombre).sort(),
      ).toEqual(['Paquete de 78', 'Visible']);
      const todo = JSON.stringify([
        h.body,
        paquetes.body,
        (await get(g, '')).body,
      ]);
      for (const secreto of ['Ana', TEL, 'Secreta', socioId])
        expect(todo).not.toContain(secreto);
      expect((await get(g, '/yo')).status).toBe(401);
      expect((await get(g, '/yo/horario')).status).toBe(401);
    });
  });

  describe('el código', () => {
    it('sale solo en el log con 4 dígitos, nunca en la respuesta, y vale 30 minutos', async () => {
      const g = await gimnasio();
      const res = await pedir(g);
      expect(res.body).toEqual({ ok: true, reenviarEnSegundos: 60 });
      expect(codigos[0].telefono).toBe('5678');
      expect(codigos[0].linea).not.toContain(TEL);
      avanzar(30 * 60 + 1);
      const v = await verificar(g, ultimoCodigo());
      expect([v.status, v.body.message]).toEqual([
        401,
        'El código venció. Pide uno nuevo.',
      ]);
    });

    it('a los 5 intentos fallidos se agota, aunque el sexto traiga el bueno', async () => {
      const g = await gimnasio();
      await pedir(g);
      const bueno = ultimoCodigo();
      const bloqueado =
        'Este código quedó bloqueado por demasiados intentos. Pide uno nuevo.';
      for (let i = 0; i < 4; i++)
        expect((await verificar(g, otroCodigo(bueno))).status).toBe(401);
      expect((await verificar(g, otroCodigo(bueno))).body.message).toBe(
        bloqueado,
      );
      // Los intentos siguientes siguen diciendo «bloqueado», no «venció».
      for (const intento of [bueno, otroCodigo(bueno)]) {
        const v = await verificar(g, intento);
        expect([v.status, v.body.message]).toEqual([401, bloqueado]);
        expect(cookieDe(v)).toBe('');
      }
      // Con un código nuevo se quita el bloqueo.
      avanzar(61);
      await pedir(g);
      expect((await verificar(g, ultimoCodigo())).body).toEqual({
        paso: 'REGISTRAR',
      });
    });

    it('se reenvía a los 60 segundos; 5 por hora y 10 por día por teléfono', async () => {
      const g = await gimnasio();
      expect((await pedir(g)).status).toBe(200);
      expect((await pedir(g)).status).toBe(429);
      for (let i = 0; i < 4; i++) {
        avanzar(61);
        expect((await pedir(g)).status).toBe(200);
      }
      avanzar(61);
      expect((await pedir(g)).status).toBe(429);
      avanzar(3600);
      for (let i = 0; i < 5; i++) {
        expect((await pedir(g)).status).toBe(200);
        avanzar(61);
      }
      avanzar(3600);
      expect((await pedir(g)).status).toBe(429);
      expect(codigos).toHaveLength(10);
    });

    it('100 por día y por negocio, con una sola alerta; no hay tope por IP (detrás del proxy es compartida)', async () => {
      const g = await gimnasio();
      const otro = await gimnasio('otro-gym');
      const desde = (i: number, gym = g) =>
        post(gym, '/acceso/pedir-codigo', {
          telefono: `55000${String(i).padStart(5, '0')}`,
        }).set('X-Forwarded-For', '10.0.0.1');
      for (let i = 0; i < 100; i++) expect((await desde(i)).status).toBe(200);
      expect((await desde(100)).status).toBe(429);
      expect((await desde(101)).status).toBe(429);
      expect((await desde(102, otro)).status).toBe(200);
      const alertas = espia.mock.calls.filter(([m]) =>
        String(m).startsWith('Tope diario'),
      );
      expect(alertas).toHaveLength(1);
    }, 60_000);

    it('sin la variable y sin número y plantilla propios no hay «Entrar» ni códigos', async () => {
      const g = await gimnasio();
      delete process.env.GIMNASIO_CODIGO_EN_LOG;
      process.env.PORTAL_CODIGO_EN_LOG = 'true';
      expect((await get(g, '')).body.accesoDisponible).toBe(false);
      expect((await pedir(g)).status).toBe(503);
      expect(codigos).toHaveLength(0);
    });

    it('en otro proyecto de Railway la variable no vale', async () => {
      const g = await gimnasio();
      process.env.RAILWAY_PROJECT_NAME = 'aelika-production';
      expect((await get(g, '')).body.accesoDisponible).toBe(false);
      process.env.RAILWAY_PROJECT_NAME = 'aelika-staging';
      expect((await get(g, '')).body.accesoDisponible).toBe(true);
    });

    it('solo teléfonos mexicanos de 10 dígitos, y los POST exigen la cabecera', async () => {
      const g = await gimnasio();
      for (const telefono of [
        '123',
        '+521 55 1234 5678',
        '1 415 555 2671',
        'abc',
      ])
        expect((await pedir(g, telefono)).status).toBe(400);
      expect(
        (
          await anon()
            .post(`${g.base}/acceso/pedir-codigo`)
            .send({ telefono: TEL })
        ).status,
      ).toBe(403);
    });
  });

  describe('tipo de error del acceso', () => {
    const falla = (r: request.Response) => [r.status, r.body.tipoError];

    it('cada respuesta de error dice su tipo, con el mismo código HTTP y texto, exista o no la cuenta', async () => {
      const g = await gimnasio();
      await g.panel().post('/gimnasio/socios', {
        nombre: 'Mariana López',
        telefono: TEL,
      });
      const OTRO = '5587654321';
      const recorrido = async (telefono: string) => {
        const vistas: unknown[] = [];
        const anotar = (r: request.Response) => {
          vistas.push({ status: r.status, ...(r.body as object) });
          return r;
        };
        await pedir(g, telefono);
        const bueno = ultimoCodigo();
        anotar(await pedir(g, telefono));
        for (let i = 0; i < 5; i++)
          anotar(await verificar(g, otroCodigo(bueno), telefono));
        for (let i = 0; i < 4; i++) {
          avanzar(61);
          await pedir(g, telefono);
        }
        avanzar(61);
        anotar(await pedir(g, telefono));
        avanzar(31 * 60);
        anotar(await verificar(g, bueno, telefono));
        return vistas;
      };
      const socio = await recorrido(TEL);
      avanzar(24 * 3600);
      const desconocido = await recorrido(OTRO);
      expect(desconocido).toEqual(socio);
      expect(
        (socio as { status: number; tipoError: string }[]).map((v) => [
          v.status,
          v.tipoError,
        ]),
      ).toEqual([
        [429, 'ESPERA_REENVIO'],
        ...Array<unknown>(4).fill([401, 'CODIGO_INCORRECTO']),
        [401, 'INTENTOS_AGOTADOS'],
        [429, 'DEMASIADAS_SOLICITUDES'],
        [401, 'CODIGO_VENCIDO'],
      ]);
      expect(socio[1]).toEqual({
        status: 401,
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Ese código no coincide. Revísalo o pide otro.',
        tipoError: 'CODIGO_INCORRECTO',
      });
      expect(socio[0]).toMatchObject({ code: 'DEMASIADOS_INTENTOS' });
    });

    it('también los datos mal escritos, el paso vencido, el aviso sin aceptar y el acceso apagado', async () => {
      const g = await gimnasio();
      expect(falla(await pedir(g, '123'))).toEqual([400, 'TELEFONO_INVALIDO']);
      expect(falla(await pedir(g, '1'.repeat(31)))).toEqual([
        400,
        'TELEFONO_INVALIDO',
      ]);
      expect(falla(await verificar(g, '12'))).toEqual([400, 'CODIGO_INVALIDO']);
      expect(falla(await verificar(g, '1234567'))).toEqual([
        400,
        'CODIGO_INVALIDO',
      ]);
      expect(
        falla(await post(g, '/acceso/confirmar', { soyYo: true })),
      ).toEqual([401, 'PASO_VENCIDO']);
      await pedir(g);
      const paso = cookieDe(await verificar(g, ultimoCodigo()));
      const registro = (cuerpo: object) =>
        post(g, '/acceso/registro', cuerpo, paso);
      expect(falla(await registro({ nombre: 'A', acepta: true }))).toEqual([
        400,
        'NOMBRE_INVALIDO',
      ]);
      expect(
        falla(await registro({ nombre: 'Ana', correo: 'a@b.c', acepta: true })),
      ).toEqual([400, 'CORREO_INVALIDO']);
      expect(falla(await registro({ nombre: 'Ana', acepta: false }))).toEqual([
        400,
        'FALTA_AVISO',
      ]);
      delete process.env.GIMNASIO_CODIGO_EN_LOG;
      expect(falla(await pedir(g))).toEqual([503, 'ACCESO_NO_DISPONIBLE']);
    });
  });

  describe('vinculación y sesión', () => {
    it('a un socio de recepción se le pregunta solo nombre e inicial y conserva su nombre', async () => {
      const g = await gimnasio();
      const alta = await g.panel().post('/gimnasio/socios', {
        nombre: 'Mariana López García',
        telefono: TEL,
      });
      expect(alta.status).toBe(201);
      await pedir(g);
      const v = await verificar(g, ultimoCodigo());
      expect(v.body).toEqual({
        paso: 'CONFIRMAR',
        nombre: 'Mariana L.',
        pideAviso: true,
      });
      // Antes de confirmar no hay sesión; registrarse encima tampoco se puede.
      expect((await get(g, '/yo', cookieDe(v))).status).toBe(401);
      expect(
        (
          await post(
            g,
            '/acceso/registro',
            { nombre: 'Otra', acepta: true },
            cookieDe(v),
          )
        ).status,
      ).toBe(401);
      // Sin aceptar el aviso no entra, y el paso sigue sirviendo.
      for (const cuerpo of [{ soyYo: true }, { soyYo: true, acepta: false }])
        expect(
          (await post(g, '/acceso/confirmar', cuerpo, cookieDe(v))).status,
        ).toBe(400);
      expect(await s.h.prisma.sesionSocio.count()).toBe(0);
      const r = await post(
        g,
        '/acceso/confirmar',
        { soyYo: true, acepta: true },
        cookieDe(v),
      );
      expect(r.body).toEqual({ entro: true });
      expect((await get(g, '/yo', cookieDe(r))).body.nombre).toBe(
        'Mariana López García',
      );
      const socios = await s.h.prisma.socioGimnasio.findMany({
        where: { tenantId: g.tenant.id },
      });
      expect(socios).toHaveLength(1);
      expect(socios[0]).toMatchObject({ creadoPorOrigen: 'PANEL' });
      expect(socios[0].telefonoVerificadoAt).not.toBeNull();
      expect(socios[0].aceptoAvisoAt).not.toBeNull();
      expect(socios[0].avisoVersion).toBe('borrador-1');
      // La siguiente vez ya no se pregunta.
      avanzar(61);
      await pedir(g);
      expect((await verificar(g, ultimoCodigo())).body).toEqual({
        paso: 'LISTO',
      });
    });

    it('quien ya aceptó el aviso no lo repite; una sesión sin aceptación deja de valer', async () => {
      const g = await gimnasio();
      const cookie = await registrar(g);
      const socio = await s.h.prisma.socioGimnasio.findFirstOrThrow({
        where: { tenantId: g.tenant.id },
      });
      // Recepción corrige el teléfono: hay que volver a confirmar, pero el aviso ya estaba aceptado.
      await g
        .panel()
        .patch(`/gimnasio/socios/${socio.id}`)
        .send({ nombre: socio.nombre, telefono: '5599990000' });
      await pedir(g, '5599990000');
      const v = await verificar(g, ultimoCodigo(), '5599990000');
      expect(v.body).toMatchObject({ paso: 'CONFIRMAR', pideAviso: false });
      const r = await post(
        g,
        '/acceso/confirmar',
        { soyYo: true },
        cookieDe(v),
      );
      expect(r.body).toEqual({ entro: true });
      const despues = await s.h.prisma.socioGimnasio.findUniqueOrThrow({
        where: { id: socio.id },
      });
      expect(despues.aceptoAvisoAt).toEqual(socio.aceptoAvisoAt);

      // Sesión abierta antes de exigir el aviso (socio de recepción sin aceptación).
      await s.h.prisma.socioGimnasio.update({
        where: { id: socio.id },
        data: { aceptoAvisoAt: null, avisoVersion: null },
      });
      expect((await get(g, '/yo', cookieDe(r))).status).toBe(401);
      expect((await get(g, '/yo', cookie)).status).toBe(401);
      avanzar(61);
      await pedir(g, '5599990000');
      expect(
        (await verificar(g, ultimoCodigo(), '5599990000')).body,
      ).toMatchObject({ paso: 'CONFIRMAR', pideAviso: true });
    });

    it('si responde que no es él, no entra ni ve nada y el pase ya no sirve', async () => {
      const g = await gimnasio();
      await g
        .panel()
        .post('/gimnasio/socios', { nombre: 'Mariana López', telefono: TEL });
      await pedir(g);
      const paso = cookieDe(await verificar(g, ultimoCodigo()));
      const no = await post(g, '/acceso/confirmar', { soyYo: false }, paso);
      expect(no.body).toEqual({ entro: false });
      expect(cookieDe(no)).toBe('');
      expect(
        (await post(g, '/acceso/confirmar', { soyYo: true }, paso)).status,
      ).toBe(401);
      expect(await s.h.prisma.sesionSocio.count()).toBe(0);
    });

    it('registrarse exige aceptar el aviso; el socio queda como autor de su propia alta', async () => {
      const g = await gimnasio();
      await pedir(g);
      const paso = cookieDe(await verificar(g, ultimoCodigo()));
      expect(
        (
          await post(
            g,
            '/acceso/registro',
            { nombre: 'Ana', acepta: false },
            paso,
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await post(
            g,
            '/acceso/registro',
            { nombre: 'Ana', correo: 'ana@', acepta: true },
            paso,
          )
        ).status,
      ).toBe(400);
      const r = await post(
        g,
        '/acceso/registro',
        { nombre: 'Ana Pérez', correo: 'ana@correo.test', acepta: true },
        paso,
      );
      expect(r.status).toBe(200);
      const socio = await s.h.prisma.socioGimnasio.findFirstOrThrow({
        where: { tenantId: g.tenant.id },
      });
      expect(socio).toMatchObject({
        creadoPorOrigen: 'SOCIO',
        creadoPorId: socio.id,
        correo: 'ana@correo.test',
      });
      expect(socio.aceptoAvisoAt).not.toBeNull();
    });

    it('la sesión se renueva, se cierra con «Cerrar sesión», caduca a los 90 días y muere si el personal cambia el teléfono', async () => {
      const g = await gimnasio();
      const cookie = await registrar(g);
      expect(cookie).toContain('__Host-gimnasio_gym-tienda=');
      avanzar(89 * 86400);
      expect((await get(g, '/yo', cookie)).status).toBe(200);
      avanzar(89 * 86400);
      expect((await get(g, '/yo', cookie)).status).toBe(200);
      avanzar(91 * 86400);
      expect((await get(g, '/yo', cookie)).status).toBe(401);

      avanzar(61);
      await pedir(g);
      const dos = await verificar(g, ultimoCodigo());
      expect(dos.body.paso).toBe('LISTO');
      await post(g, '/acceso/cerrar', {}, cookieDe(dos));
      expect((await get(g, '/yo', cookieDe(dos))).status).toBe(401);

      avanzar(61);
      await pedir(g);
      const tres = cookieDe(await verificar(g, ultimoCodigo()));
      avanzar(61);
      await pedir(g);
      const cuatro = cookieDe(await verificar(g, ultimoCodigo()));
      const socio = await s.h.prisma.socioGimnasio.findFirstOrThrow({
        where: { tenantId: g.tenant.id },
      });
      const cambio = await g
        .panel()
        .patch(`/gimnasio/socios/${socio.id}`)
        .send({ nombre: socio.nombre, telefono: '5599990000' });
      expect(cambio.status).toBe(200);
      for (const c of [tres, cuatro])
        expect((await get(g, '/yo', c)).status).toBe(401);
      expect(await s.h.prisma.sesionSocio.count()).toBe(0);
    });

    it('la sesión de un gimnasio no sirve en otro', async () => {
      const a = await gimnasio();
      const b = await gimnasio('otro-gym');
      const cookie = await registrar(a);
      const token = cookie.split('=')[1];
      expect(
        (await get(b, '/yo', `__Host-gimnasio_otro-gym=${token}`)).status,
      ).toBe(401);
    });
  });

  describe('reservar y cancelar', () => {
    it('sin paquete no reserva y se le dice que lo compre en recepción', async () => {
      const g = await gimnasio();
      await s.h.prisma.paquete.create({
        data: {
          tenantId: g.tenant.id,
          nombre: '8 clases',
          clases: 8,
          precio: 890,
          visible: true,
          aceptaEfectivo: true,
          aceptaTarjeta: false,
          orden: 0,
        },
      });
      const c = await clase(g, '2026-10-01');
      const cookie = await registrar(g);
      const r = await post(
        g,
        '/yo/reservaciones',
        { claseId: c.id, llave: 'intento-0001' },
        cookie,
      );
      expect([r.status, r.body.message]).toEqual([
        409,
        'No tienes un paquete vigente. Cómpralo en recepción para poder reservar.',
      ]);
      expect((await get(g, '/yo', cookie)).body).toMatchObject({
        paquete: null,
        puedeReservar: false,
      });
    });

    it('reserva y cancela con las reglas del panel; la autoría queda como del socio y «socioId» del cuerpo se ignora', async () => {
      const g = await gimnasio();
      const lejos = await clase(g, '2026-10-02');
      const pronto = await clase(g, HOY, '12:00');
      const cookie = await registrar(g);
      const ajenaCookie = await registrar(g, '5587654321', 'Beto Ruiz');
      const socioId = await venderPaquete(g);
      const otroId = await venderPaquete(g, '5587654321');

      const r = await post(
        g,
        '/yo/reservaciones',
        { claseId: lejos.id, llave: 'intento-0001', socioId: otroId },
        cookie,
      );
      expect(r.status).toBe(201);
      const doble = await post(
        g,
        '/yo/reservaciones',
        { claseId: lejos.id, llave: 'intento-0001' },
        cookie,
      );
      expect(doble.body).toEqual({ id: r.body.id, reutilizada: true });
      const fila = await s.h.prisma.reservacion.findUniqueOrThrow({
        where: { id: r.body.id },
      });
      expect(fila).toMatchObject({
        socioId,
        creadaPorId: socioId,
        creadaPorOrigen: 'SOCIO',
      });

      // Ajena: ni la ve ni la cancela.
      expect((await get(g, '/yo', ajenaCookie)).body.reservaciones).toEqual([]);
      const robo = await post(
        g,
        `/yo/reservaciones/${r.body.id}/cancelar`,
        {},
        ajenaCookie,
      );
      expect([robo.status, robo.body.message]).toEqual([
        404,
        'Reservación no encontrada',
      ]);
      expect(
        (await get(g, '/yo/horario', ajenaCookie)).body.clases.map(
          (c: { reservacionId: string | null }) => c.reservacionId,
        ),
      ).toEqual([null, null]);

      const tarde = await post(
        g,
        '/yo/reservaciones',
        { claseId: pronto.id, llave: 'intento-0002' },
        cookie,
      );
      const c1 = await post(
        g,
        `/yo/reservaciones/${tarde.body.id}/cancelar`,
        { devolver: true },
        cookie,
      );
      expect(c1.body).toEqual({ id: tarde.body.id, devuelta: false });
      const c2 = await post(
        g,
        `/yo/reservaciones/${r.body.id}/cancelar`,
        {},
        cookie,
      );
      expect(c2.body).toEqual({ id: r.body.id, devuelta: true });
      const cancelada = await s.h.prisma.reservacion.findUniqueOrThrow({
        where: { id: r.body.id },
      });
      expect(cancelada).toMatchObject({
        canceladaPorId: socioId,
        canceladaPorOrigen: 'SOCIO',
      });
      const movimientos = await s.h.prisma.movimientoClases.findMany({
        where: { reservacionId: r.body.id },
      });
      expect(movimientos.map((m) => m.porOrigen)).toEqual(['SOCIO', 'SOCIO']);
      const yo = (await get(g, '/yo', cookie)).body;
      expect(yo.paquete).toMatchObject({
        clasesRestantes: 7,
        clasesTotales: 8,
      });
      expect(JSON.stringify(yo)).not.toMatch(/Secreta|Beto/);
    });

    it('muestra la clase que el gimnasio canceló (con la devolución) y la que movió', async () => {
      const g = await gimnasio();
      const una = await clase(g, '2026-10-01');
      const dos = await clase(g, '2026-10-02');
      const cookie = await registrar(g);
      await venderPaquete(g);
      await post(
        g,
        '/yo/reservaciones',
        { claseId: una.id, llave: 'intento-0001' },
        cookie,
      );
      await post(
        g,
        '/yo/reservaciones',
        { claseId: dos.id, llave: 'intento-0002' },
        cookie,
      );
      expect(
        (
          await g
            .panel()
            .post(`/gimnasio/clases/${una.id}/cancelar`, { alcance: 'SOLO' })
        ).status,
      ).toBe(201);
      const movida = await g.panel().patch(`/gimnasio/clases/${dos.id}`).send({
        disciplinaId: g.disciplina.id,
        instructor: 'Diego',
        cupo: 10,
        duracionMinutos: 50,
        hora: '19:00',
        alcance: 'SOLO',
        confirmarReservaciones: true,
      });
      expect([movida.status, movida.body.message]).toEqual([200, undefined]);
      const yo = (await get(g, '/yo', cookie)).body;
      expect(yo.reservaciones).toEqual([
        expect.objectContaining({
          claseId: dos.id,
          estado: 'ACTIVA',
          cambioDeHorario: true,
          devolveria: true,
          hora: '19:00',
        }),
        expect.objectContaining({ claseId: una.id, estado: 'CLASE_CANCELADA' }),
      ]);
      expect(yo.paquete.clasesRestantes).toBe(7);
    });
  });
});
