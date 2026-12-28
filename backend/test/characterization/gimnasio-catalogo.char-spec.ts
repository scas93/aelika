import { deflateSync, crc32 } from 'zlib';
import request from 'supertest';
import type { Server } from 'http';
import { tokenFor } from './auth';
import { auth, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';

// Gimnasio, etapa 1 (docs/gimnasio.md): paquetes, disciplinas, clases y series, ajustes y usuarios.
// El reloj está fijo en el miércoles 2026-09-30, 10:00 de Ciudad de México.
const bloque = (tipo: string, datos: Buffer) => {
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const b = Buffer.alloc(cuerpo.length + 8);
  b.writeUInt32BE(datos.length, 0);
  cuerpo.copy(b, 4);
  b.writeUInt32BE(crc32(cuerpo), b.length - 4);
  return b;
};
/** PNG real de 1 × 1. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  bloque('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
  bloque('IDAT', deflateSync(Buffer.from([0, 0, 0, 0]))),
  bloque('IEND', Buffer.alloc(0)),
]);

describe('Gimnasio · catálogo', () => {
  const s = usarSuite();
  const CODIGO = 'TIPO_NEGOCIO_NO_SOPORTADO';
  const ROLES = ['DUENO', 'GERENTE', 'OPERADOR'] as const;

  async function gimnasio(slug = 'gimnasio-prueba') {
    const tenant = await s.h.prisma.tenant.create({
      data: {
        slug,
        nombre: 'Gimnasio',
        tipoStorefront: 'GIMNASIO',
        botApiKey: `llave-${slug}`,
      },
    });
    const usuarios = {} as Record<
      (typeof ROLES)[number],
      { id: string; email: string }
    >;
    for (const rol of ROLES) {
      usuarios[rol] = await s.h.prisma.user.create({
        data: {
          tenantId: tenant.id,
          nombre: rol,
          email: `${rol}@${slug}.test`,
          passwordHash: 'x',
          rol,
        },
      });
    }
    const api = (rol: (typeof ROLES)[number] = 'DUENO') =>
      auth(s.h, tokenFor(s.h.jwt, usuarios[rol], tenant.id, rol));
    return { tenant, usuarios, api };
  }

  const paquete = (extra: Record<string, unknown> = {}) => ({
    nombre: '10 clases',
    clases: 10,
    precio: 900,
    aceptaTarjeta: true,
    aceptaEfectivo: true,
    limitePorPersona: null,
    visible: true,
    masElegido: false,
    ...extra,
  });
  const prueba = (extra: Record<string, unknown> = {}) =>
    paquete({
      nombre: 'Prueba',
      clases: 1,
      precio: 50,
      aceptaEfectivo: false,
      limitePorPersona: 1,
      esPrueba: true,
      ...extra,
    });

  type Gym = Awaited<ReturnType<typeof gimnasio>>;

  async function disciplina(g: Gym, nombre = 'Funcional') {
    const res = await g.api().post('/gimnasio/disciplinas', { nombre });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }
  const clase = (
    disciplinaId: string,
    extra: Record<string, unknown> = {},
  ) => ({
    disciplinaId,
    instructor: 'Ana',
    cupo: 14,
    duracionMinutos: 50,
    fecha: '2026-10-01',
    hora: '07:00',
    ...extra,
  });
  const clases = (g: Gym) =>
    s.h.prisma.clase.findMany({
      where: { tenantId: g.tenant.id },
      orderBy: { inicio: 'asc' },
    });
  const fecha = (d: Date | null) => d!.toISOString().slice(0, 10);

  it('cada rol entra solo a lo suyo', async () => {
    const g = await gimnasio();
    const permitido: Array<[string, (typeof ROLES)[number][]]> = [
      ['/gimnasio/hoy', ['DUENO', 'GERENTE', 'OPERADOR']],
      ['/gimnasio/clases', ['DUENO', 'GERENTE']],
      ['/gimnasio/paquetes', ['DUENO', 'GERENTE']],
      ['/gimnasio/disciplinas', ['DUENO', 'GERENTE']],
      ['/gimnasio/ajustes', ['DUENO']],
      // Etapa 2 (Recepción): el Operador ve socios y los paquetes que puede vender, sin abrir la administración de Paquetes.
      ['/gimnasio/socios', ['DUENO', 'GERENTE', 'OPERADOR']],
      ['/gimnasio/paquetes-vendibles', ['DUENO', 'GERENTE', 'OPERADOR']],
      ['/users', ['DUENO']],
    ];
    for (const [url, roles] of permitido) {
      for (const rol of ROLES) {
        const res = await g.api(rol).get(url);
        expect([rol, url, res.status]).toEqual([
          rol,
          url,
          roles.includes(rol) ? 200 : 403,
        ]);
      }
    }
    for (const rol of ['OPERADOR'] as const) {
      expect(
        (await g.api(rol).post('/gimnasio/paquetes', paquete())).status,
      ).toBe(403);
      expect(
        (await g.api(rol).post('/gimnasio/clases', clase('x'))).status,
      ).toBe(403);
      expect(
        (await g.api(rol).post('/gimnasio/disciplinas', { nombre: 'x' }))
          .status,
      ).toBe(403);
    }
  });

  it('menudeo, mayoreo y hotel no pueden usar nada del gimnasio y su /users no cambia', async () => {
    for (const tipo of ['RETAIL_B2C', 'RETAIL_B2B', 'HOTEL'] as const) {
      await s.h.prisma.tenant.update({
        where: { id: s.base.tenant.id },
        data: { tipoStorefront: tipo },
      });
      const api = apiRol(s.h, s.base, 'DUENO');
      for (const url of [
        'hoy',
        'clases',
        'paquetes',
        'disciplinas',
        'ajustes',
        'socios',
        'paquetes-vendibles',
      ]) {
        const res = await api.get(`/gimnasio/${url}`);
        expect([tipo, url, res.status, res.body.code]).toEqual([
          tipo,
          url,
          403,
          CODIGO,
        ]);
      }
      expect((await api.post('/gimnasio/paquetes', paquete())).status).toBe(
        403,
      );
      expect((await apiRol(s.h, s.base, 'GERENTE').get('/users')).status).toBe(
        200,
      );
    }
    expect(await s.h.prisma.paquete.count()).toBe(0);
  });

  it('paquetes: precio mínimo, métodos y las tres condiciones de la clase de prueba', async () => {
    const g = await gimnasio();
    const rechazo = async (cuerpo: object, mensaje: RegExp) => {
      const res = await g.api().post('/gimnasio/paquetes', cuerpo);
      expect(res.status).toBe(400);
      expect(String(res.body.message)).toMatch(mensaje);
    };
    await rechazo(paquete({ precio: 9.99 }), /precio mínimo es \$10\.00/);
    await rechazo(prueba({ precio: undefined }), /precio mínimo es \$10\.00/);
    await rechazo(
      prueba({ aceptaEfectivo: true }),
      /prueba solo se paga con tarjeta/,
    );
    await rechazo(prueba({ clases: 5 }), /prueba es de 1 clase/);
    await rechazo(prueba({ limitePorPersona: null }), /una por persona/);
    await rechazo(
      paquete({ aceptaTarjeta: false, aceptaEfectivo: false }),
      /al menos un método de pago/,
    );
    expect(await s.h.prisma.paquete.count()).toBe(0);

    const creada = await g
      .api()
      .post('/gimnasio/paquetes', prueba({ precio: 10 }));
    expect(creada.status).toBe(201);
    expect(creada.body).toMatchObject({
      esPrueba: true,
      precio: '10.00',
      vigenciaDias: 30,
    });
    expect((await g.api().post('/gimnasio/paquetes', prueba())).status).toBe(
      409,
    );
    for (const cambio of [
      { aceptaEfectivo: true },
      { clases: 2 },
      { limitePorPersona: 2 },
      { esPrueba: false },
    ]) {
      const res = await g
        .api()
        .patch(`/gimnasio/paquetes/${creada.body.id}`)
        .send(prueba(cambio));
      expect(res.status).toBe(400);
    }
    // La clase suelta es un paquete normal: puede pagarse en efectivo.
    const suelta = await g
      .api()
      .post('/gimnasio/paquetes', paquete({ clases: 1, aceptaTarjeta: false }));
    expect(suelta.status).toBe(201);
  });

  it('paquetes: un solo «Más elegido», orden y aislamiento entre gimnasios', async () => {
    const g = await gimnasio();
    const a = (
      await g
        .api()
        .post('/gimnasio/paquetes', paquete({ nombre: 'A', masElegido: true }))
    ).body;
    const b = (
      await g
        .api()
        .post('/gimnasio/paquetes', paquete({ nombre: 'B', masElegido: true }))
    ).body;
    const lista = async () =>
      (await g.api().get('/gimnasio/paquetes')).body as Array<{
        nombre: string;
        masElegido: boolean;
      }>;
    expect((await lista()).map((p) => [p.nombre, p.masElegido])).toEqual([
      ['A', false],
      ['B', true],
    ]);
    expect(
      (
        await g
          .api()
          .put('/gimnasio/paquetes/orden')
          .send({ ids: [b.id, a.id] })
      ).status,
    ).toBe(200);
    expect((await lista()).map((p) => p.nombre)).toEqual(['B', 'A']);

    const otro = await gimnasio('otro-gimnasio');
    expect((await otro.api().get('/gimnasio/paquetes')).body).toEqual([]);
    expect(
      (await otro.api().patch(`/gimnasio/paquetes/${a.id}`).send(paquete()))
        .status,
    ).toBe(404);
    expect(
      (
        await otro
          .api()
          .put('/gimnasio/paquetes/orden')
          .send({ ids: [a.id] })
      ).status,
    ).toBe(404);
    const d = await disciplina(g);
    expect((await otro.api().post('/gimnasio/clases', clase(d))).status).toBe(
      404,
    );
    expect((await otro.api().delete(`/gimnasio/disciplinas/${d}`)).status).toBe(
      404,
    );
    expect((await g.api().post('/gimnasio/clases', clase(d))).status).toBe(201);
    const [una] = await clases(g);
    expect(
      (
        await otro
          .api()
          .patch(`/gimnasio/clases/${una.id}`)
          .send({ ...clase(d), alcance: 'SOLO' })
      ).status,
    ).not.toBe(200);
    expect(
      (
        await otro
          .api()
          .post(`/gimnasio/clases/${una.id}/cancelar`, { alcance: 'SOLO' })
      ).status,
    ).toBe(404);
    expect((await clases(g))[0].canceladaAt).toBeNull();
  });

  const semanal = { dias: [1, 2, 3, 4, 5], fecha: '2026-10-05' };

  it('series: 1 semana de lunes a viernes son 5 clases y 2 meses las del calendario, sin duplicar', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    const res = await g
      .api()
      .post('/gimnasio/clases', clase(d, { ...semanal }));
    expect([res.status, res.body.creadas]).toEqual([201, 5]); // sin `periodo` es 1 semana
    const semana = await clases(g);
    expect(semana.map((c) => fecha(c.fechaSerie))).toEqual([
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
    expect(semana[0].inicio.toISOString()).toBe('2026-10-05T13:00:00.000Z');

    const otro = await gimnasio('otro-gimnasio');
    const d2 = await disciplina(otro);
    await otro
      .api()
      .post(
        '/gimnasio/clases',
        clase(d2, { ...semanal, periodo: 'DOS_MESES' }),
      );
    const meses = await clases(otro);
    // Del 5 de octubre al 4 de diciembre.
    expect(meses).toHaveLength(45);
    expect(fecha(meses[44].fechaSerie)).toBe('2026-12-04');
    expect(
      new Set(meses.map((c) => `${c.serieId} ${fecha(c.fechaSerie)}`)).size,
    ).toBe(45);
    // La llave única impide una segunda clase de la misma serie en la misma fecha.
    const copia = { ...meses[0], id: undefined };
    await expect(s.h.prisma.clase.create({ data: copia })).rejects.toThrow(
      /Unique constraint/,
    );

    expect(
      (
        await g
          .api()
          .post(
            '/gimnasio/clases',
            clase(d, { ...semanal, periodo: 'UN_ANIO' }),
          )
      ).status,
    ).toBe(400);
  });

  it('series: no se crea nada después de guardar, y «cargadas hasta» sigue a las clases por venir', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    const hasta = async () =>
      (await g.api().get('/gimnasio/clases')).body.cargadasHasta as
        string | null;
    expect(await hasta()).toBeNull();
    await g.api().post('/gimnasio/clases', clase(d, { ...semanal }));
    expect(await hasta()).toBe('2026-10-09');

    const ultima = (await clases(g))[4];
    await g
      .api()
      .post(`/gimnasio/clases/${ultima.id}/cancelar`, { alcance: 'SOLO' });
    expect(await hasta()).toBe('2026-10-08');

    jest.setSystemTime(new Date('2026-11-02T16:00:00.000Z'));
    await g.api().get('/gimnasio/hoy');
    expect(await hasta()).toBeNull();
    expect(await clases(g)).toHaveLength(5);
  });

  it('series: la de hoy no crea una hora que ya pasó, y sin ninguna clase posible se rechaza', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    await g.api().post(
      '/gimnasio/clases',
      clase(d, {
        fecha: '2026-09-30',
        hora: '08:00',
        dias: [3],
        periodo: 'DOS_SEMANAS',
      }),
    );
    expect((await clases(g)).map((c) => fecha(c.fechaSerie))).toEqual([
      '2026-10-07',
    ]);
    // Del 30 de septiembre al 6 de octubre solo hay un miércoles, y su hora ya pasó.
    const vacia = await g
      .api()
      .post(
        '/gimnasio/clases',
        clase(d, { fecha: '2026-09-30', hora: '08:00', dias: [3] }),
      );
    expect(vacia.status).toBe(400);
    expect(await s.h.prisma.serieClase.count()).toBe(1);
  });

  it('«esta y las siguientes» parte la serie y deja intactas las anteriores, las excepciones y las series ajenas', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    const jueves = { dias: [4], periodo: 'UN_MES' };
    await g.api().post('/gimnasio/clases', clase(d, jueves));
    await g
      .api()
      .post(
        '/gimnasio/clases',
        clase(d, { ...jueves, hora: '18:00', instructor: 'Beto' }),
      );
    const serie = (await clases(g)).filter((c) => c.instructor === 'Ana');
    expect(serie).toHaveLength(5); // 1, 8, 15, 22 y 29 de octubre

    // La del 22 se edita sola y la del 29 se cancela sola.
    const solo = await g
      .api()
      .patch(`/gimnasio/clases/${serie[3].id}`)
      .send({
        ...clase(d, { instructor: 'Suplente', hora: '07:30' }),
        fecha: '2026-10-22',
        alcance: 'SOLO',
      });
    expect(solo.status).toBe(200);
    expect(
      (
        await g
          .api()
          .post(`/gimnasio/clases/${serie[4].id}/cancelar`, { alcance: 'SOLO' })
      ).status,
    ).toBe(201);

    const sinFecha = {
      disciplinaId: d,
      instructor: 'Carla',
      cupo: 20,
      duracionMinutos: 60,
      hora: '08:00',
      alcance: 'SIGUIENTES',
    };
    expect(
      (
        await g
          .api()
          .patch(`/gimnasio/clases/${serie[1].id}`)
          .send({ ...sinFecha, fecha: '2026-10-09' })
      ).status,
    ).toBe(400);
    expect(
      (await g.api().patch(`/gimnasio/clases/${serie[1].id}`).send(sinFecha))
        .status,
    ).toBe(200);

    const despues = await clases(g);
    const porId = new Map(despues.map((c) => [c.id, c]));
    expect(despues).toHaveLength(10);
    expect(porId.get(serie[0].id)).toEqual(serie[0]);
    for (const i of [1, 2]) {
      expect(porId.get(serie[i].id)).toMatchObject({
        instructor: 'Carla',
        cupo: 20,
        duracionMinutos: 60,
      });
      expect(porId.get(serie[i].id)!.inicio.toISOString().slice(11, 16)).toBe(
        '14:00',
      );
      expect(porId.get(serie[i].id)!.serieId).not.toBe(serie[0].serieId);
    }
    expect(porId.get(serie[3].id)).toMatchObject({
      instructor: 'Suplente',
      cupo: 14,
    });
    expect(porId.get(serie[4].id)!.canceladaAt).not.toBeNull();
    expect(despues.filter((c) => c.instructor === 'Beto')).toHaveLength(5);
  });

  it('el aviso de «esta y las siguientes» usa la última clase real de la serie, no el fin de la ventana', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    // Lunes a viernes, 1 semana: la ventana termina el domingo 11, pero la última clase es el viernes 9.
    await g.api().post('/gimnasio/clases', clase(d, { ...semanal }));
    const lunes = (await clases(g))[0];
    const hastaDe = async () =>
      (
        await g.api().get('/gimnasio/clases?desde=2026-10-05')
      ).body.clases.find((c: { id: string }) => c.id === lunes.id).serie.hasta;
    expect(await hastaDe()).toBe('2026-10-09');
    // Cancelar solo el viernes: la última clase afectada pasa a ser el jueves 8.
    const viernes = (await clases(g))[4];
    await g.api().post(`/gimnasio/clases/${viernes.id}/cancelar`, { alcance: 'SOLO' });
    expect(await hastaDe()).toBe('2026-10-08');
  });

  it('cancelar «esta y las siguientes» corta la serie y no toca las anteriores', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    await g
      .api()
      .post('/gimnasio/clases', clase(d, { dias: [4], periodo: 'DOS_MESES' }));
    const serie = await clases(g);
    expect(
      (
        await g.api().post(`/gimnasio/clases/${serie[2].id}/cancelar`, {
          alcance: 'SIGUIENTES',
        })
      ).status,
    ).toBe(201);
    jest.setSystemTime(new Date('2026-10-09T16:00:00.000Z'));
    const despues = await clases(g);
    expect(despues).toHaveLength(serie.length);
    expect(despues.map((c) => c.canceladaAt === null)).toEqual(
      serie.map((_, i) => i < 2),
    );
    // Las pasadas ya no se editan ni se cancelan.
    expect(
      (
        await g
          .api()
          .post(`/gimnasio/clases/${serie[0].id}/cancelar`, { alcance: 'SOLO' })
      ).status,
    ).toBe(409);
  });

  it('el cupo no baja de los lugares ocupados y «Hoy» trae solo las del día', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    await g
      .api()
      .post(
        '/gimnasio/clases',
        clase(d, { fecha: '2026-09-30', hora: '23:30' }),
      );
    await g
      .api()
      .post(
        '/gimnasio/clases',
        clase(d, { fecha: '2026-10-01', hora: '00:00' }),
      );
    const [hoy] = await clases(g);
    await s.h.prisma.clase.update({
      where: { id: hoy.id },
      data: { ocupados: 3 },
    });
    const bajar = await g
      .api()
      .patch(`/gimnasio/clases/${hoy.id}`)
      .send({
        ...clase(d, { fecha: '2026-09-30', hora: '23:30', cupo: 2 }),
        alcance: 'SOLO',
      });
    expect(bajar.status).toBe(409);
    const vista = await g.api('OPERADOR').get('/gimnasio/hoy');
    expect(vista.body.hoy).toBe('2026-09-30');
    expect(vista.body.clases).toHaveLength(1);
    expect(vista.body.clases[0]).toMatchObject({
      hora: '23:30',
      horaFin: '00:20',
      ocupados: 3,
      estado: 'PROXIMA',
    });
  });

  it('una disciplina con clases por venir no se quita; sin ellas sí, y las pasadas conservan su nombre', async () => {
    const g = await gimnasio();
    const d = await disciplina(g);
    expect(
      (await g.api().post('/gimnasio/disciplinas', { nombre: 'funcional' }))
        .status,
    ).toBe(409);
    await g.api().post('/gimnasio/clases', clase(d));
    expect((await g.api().delete(`/gimnasio/disciplinas/${d}`)).status).toBe(
      409,
    );
    jest.setSystemTime(new Date('2026-10-02T16:00:00.000Z'));
    expect((await g.api().delete(`/gimnasio/disciplinas/${d}`)).status).toBe(
      200,
    );
    expect((await g.api().get('/gimnasio/disciplinas')).body).toEqual([]);
    const semana = await g.api().get('/gimnasio/clases?desde=2026-10-01');
    expect(semana.body.clases[0]).toMatchObject({
      disciplina: 'Funcional',
      estado: 'TERMINADA',
    });
  });

  it('ajustes: 12 horas por defecto y solo las opciones del diseño', async () => {
    const g = await gimnasio();
    expect((await g.api().get('/gimnasio/ajustes')).body).toEqual({
      nombre: 'Gimnasio',
      colorMarca: null,
      horasCancelacion: 12,
      direccion: null,
      telefono: null,
      logoUrl: null,
      logoFondo: null,
      horario: expect.objectContaining({
        lunes: { abierto: false, apertura: null, cierre: null },
      }),
    });
    const guardar = (horasCancelacion: number) =>
      g.api().patch('/gimnasio/ajustes').send({
        nombre: 'Somos Fuertes',
        colorMarca: 'VIOLETA',
        horasCancelacion,
      });
    expect((await guardar(3)).status).toBe(400);
    expect((await guardar(48)).body).toMatchObject({
      nombre: 'Somos Fuertes',
      colorMarca: 'VIOLETA',
      horasCancelacion: 48,
    });
  });

  it('ajustes: datos de recepción; solo el Dueño, teléfono normalizado y la tienda publicada los muestra', async () => {
    const g = await gimnasio();
    const base = { nombre: 'Gimnasio', horasCancelacion: 12 };
    const cerrado = { abierto: false, apertura: null, cierre: null };
    const dia = { abierto: true, apertura: '06:00', cierre: '21:00' };
    const horario = {
      lunes: dia,
      martes: dia,
      miercoles: dia,
      jueves: dia,
      viernes: dia,
      sabado: cerrado,
      domingo: cerrado,
    };
    const guardar = (
      extra: Record<string, unknown>,
      rol?: 'GERENTE' | 'OPERADOR',
    ) =>
      g
        .api(rol)
        .patch('/gimnasio/ajustes')
        .send({ ...base, ...extra });
    const { slug } = g.tenant;
    await s.h.prisma.tenant.update({
      where: { id: g.tenant.id },
      data: { estadoTienda: 'PUBLICADA' },
    });
    const tienda = async () =>
      (
        await request(s.h.app.getHttpServer() as Server).get(
          `/public/gimnasio/${slug}`,
        )
      ).body;

    // Sin capturar nada, la tienda no recibe ningún dato de recepción.
    expect(await tienda()).toMatchObject({
      ubicacion: null,
      telefono: null,
      horario: null,
    });

    for (const rol of ['GERENTE', 'OPERADOR'] as const)
      expect((await guardar({ telefono: '5512345678' }, rol)).status).toBe(403);
    for (const telefono of ['12345', '55 1234 567a', '+521 55 1234 5678']) {
      const res = await guardar({ telefono, direccion: 'No se guarda' });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('10 dígitos');
    }
    expect((await tienda()).ubicacion).toBeNull();

    const res = await guardar({
      telefono: '+52 55-1234 5678',
      direccion: '  Av. Uno 10  ',
      horario,
    });
    expect(res.body).toMatchObject({
      telefono: '5512345678',
      direccion: 'Av. Uno 10',
      horario,
    });
    expect(await tienda()).toMatchObject({
      telefono: '5512345678',
      ubicacion: 'Av. Uno 10',
      horario,
    });

    // Sin mandarlos no cambian; vacíos se borran.
    expect((await guardar({})).body.telefono).toBe('5512345678');
    await guardar({
      telefono: '',
      direccion: '',
      horario: {
        ...horario,
        lunes: cerrado,
        martes: cerrado,
        miercoles: cerrado,
        jueves: cerrado,
        viernes: cerrado,
      },
    });
    expect(await tienda()).toMatchObject({
      ubicacion: null,
      telefono: null,
      horario: null,
    });
  });

  it('ajustes: logo del gimnasio; solo el Dueño, mismas reglas de archivo, reemplazar y quitar borran el anterior', async () => {
    const g = await gimnasio();
    const { id, slug } = g.tenant;
    await s.h.prisma.tenant.update({
      where: { id },
      data: { estadoTienda: 'PUBLICADA' },
    });
    const anon = () => request(s.h.app.getHttpServer() as Server);
    const tienda = async () =>
      (await anon().get(`/public/gimnasio/${slug}`)).body;
    const subir = (
      rol: (typeof ROLES)[number],
      archivo?: Buffer,
      fondo?: string,
    ) => {
      const peticion = anon()
        .post('/gimnasio/ajustes/logo')
        .set(
          'Authorization',
          `Bearer ${tokenFor(s.h.jwt, g.usuarios[rol], id, rol)}`,
        );
      if (fondo) void peticion.field('fondo', fondo);
      if (archivo) void peticion.attach('file', archivo, 'logo.png');
      return peticion;
    };
    expect(await tienda()).toMatchObject({ logoUrl: null, logoFondo: null });

    for (const rol of ['GERENTE', 'OPERADOR'] as const) {
      expect((await subir(rol, PNG)).status).toBe(403);
      expect((await g.api(rol).delete('/gimnasio/ajustes/logo')).status).toBe(
        403,
      );
    }
    for (const archivo of [
      PNG.subarray(0, 30),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    ])
      expect((await subir('DUENO', archivo)).status).toBe(400);
    expect(
      (await subir('DUENO', Buffer.alloc(5 * 1024 * 1024 + 10))).status,
    ).toBe(413);
    expect((await subir('DUENO', undefined, 'OSCURO')).status).toBe(400);
    expect((await subir('DUENO', PNG, 'ROJO')).status).toBe(400);
    expect(s.h.fakes.r2Subir).not.toHaveBeenCalled();

    const primero = (await subir('DUENO', PNG, 'OSCURO')).body;
    expect(primero).toMatchObject({ logoFondo: 'OSCURO' });
    expect(primero.logoUrl).toContain(`/logos/${id}/`);
    expect(await tienda()).toMatchObject({
      logoUrl: primero.logoUrl,
      logoFondo: 'OSCURO',
    });
    // Solo el fondo: no se vuelve a subir nada.
    expect((await subir('DUENO', undefined, 'NINGUNO')).body).toMatchObject({
      logoUrl: primero.logoUrl,
      logoFondo: null,
    });
    expect(s.h.fakes.r2Subir).toHaveBeenCalledTimes(1);

    const segundo = (await subir('DUENO', PNG)).body.logoUrl as string;
    expect(segundo).not.toBe(primero.logoUrl);
    expect(s.h.fakes.r2Borrar).toHaveBeenCalledWith(
      primero.logoUrl,
      `logos/${id}/`,
    );
    const quitado = await g.api().delete('/gimnasio/ajustes/logo');
    expect(quitado.body).toMatchObject({ logoUrl: null, logoFondo: null });
    expect(s.h.fakes.r2Borrar).toHaveBeenCalledWith(segundo, `logos/${id}/`);
    expect(await tienda()).toMatchObject({ logoUrl: null, logoFondo: null });
  });

  it('usuarios: el Dueño crea Operador o Gerente (no otro Dueño) y los desactiva', async () => {
    const g = await gimnasio();
    const nuevo = { nombre: 'Recepción', email: 'recepcion@gimnasio.test' };
    expect(
      (await g.api().post('/users', { ...nuevo, rol: 'DUENO' })).status,
    ).toBe(403);
    const creado = await g.api().post('/users', { ...nuevo, rol: 'OPERADOR' });
    expect(creado.status).toBe(201);
    expect(creado.body.temporaryPassword).toEqual(expect.any(String));
    expect(
      (await g.api().patch(`/users/${creado.body.id}`).send({ rol: 'DUENO' }))
        .status,
    ).toBe(403);
    const baja = await g
      .api()
      .patch(`/users/${creado.body.id}`)
      .send({ activo: false });
    expect(baja.body.activo).toBe(false);
    expect(
      (
        await g
          .api('GERENTE')
          .patch(`/users/${creado.body.id}`)
          .send({ activo: true })
      ).status,
    ).toBe(403);
  });
});
