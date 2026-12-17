import { tokenFor } from './auth';
import { auth, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import { instanteEnMexico } from '../../src/common/horario';

// Gimnasio, etapa 3a (Reservas, docs/gimnasio.md): reservar, cancelar, devolver y ampliar la vigencia.
// El reloj está fijo en el miércoles 2026-09-30, 10:00 de Ciudad de México; `jest.setSystemTime` lo mueve.
describe('Gimnasio · reservaciones', () => {
  const s = usarSuite();
  const ROLES = ['DUENO', 'GERENTE', 'OPERADOR'] as const;
  type Rol = (typeof ROLES)[number];
  const HOY = '2026-09-30';
  const ya = (iso: string) => jest.setSystemTime(new Date(iso));
  let llaveN = 0;
  const llave = () => `llave-${(llaveN += 1)}-${Math.random().toString(36).slice(2)}`;

  async function gimnasio(slug = 'gimnasio-prueba') {
    const tenant = await s.h.prisma.tenant.create({
      data: { slug, nombre: 'Gimnasio', tipoStorefront: 'GIMNASIO', botApiKey: `llave-${slug}` },
    });
    const usuarios = {} as Record<Rol, { id: string; email: string }>;
    for (const rol of ROLES) {
      usuarios[rol] = await s.h.prisma.user.create({
        data: { tenantId: tenant.id, nombre: `Usuario ${rol}`, email: `${rol}@${slug}.test`, passwordHash: 'x', rol },
      });
    }
    // El token se firma en cada llamada: así sigue vigente aunque se mueva el reloj.
    const api = (rol: Rol = 'DUENO') => auth(s.h, tokenFor(s.h.jwt, usuarios[rol], tenant.id, rol));
    const disciplina = await s.h.prisma.disciplina.create({ data: { tenantId: tenant.id, nombre: 'TRX' } });
    const otraDisciplina = await s.h.prisma.disciplina.create({ data: { tenantId: tenant.id, nombre: 'Yoga' } });
    return { tenant, usuarios, api, disciplina, otraDisciplina };
  }
  type Gym = Awaited<ReturnType<typeof gimnasio>>;

  async function paquete(g: Gym, extra: Record<string, unknown> = {}) {
    const res = await g.api().post('/gimnasio/paquetes', {
      nombre: 'Paquete 8 clases', clases: 8, precio: 890, aceptaTarjeta: true, aceptaEfectivo: true,
      limitePorPersona: null, visible: true, masElegido: false, ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  async function socio(g: Gym, nombre = 'Ana Pérez', telefono = '5512345678') {
    const res = await g.api('OPERADOR').post('/gimnasio/socios', { nombre, telefono });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  const comprar = async (g: Gym, paqueteId: string, socioId: string) => {
    const res = await g.api('OPERADOR').post('/gimnasio/compras', { paqueteId, socioId, llave: llave() });
    expect(res.status).toBe(201);
    return res.body.compra.id as string;
  };

  /** Un socio con un paquete de 8 clases ya activo. */
  async function socioConPaquete(g: Gym, nombre = 'Ana Pérez', telefono = '5512345678', clases: number | null = 8) {
    const p = await paquete(g, { nombre: `Paquete ${clases ?? 'ilimitado'}`, clases });
    const id = await socio(g, nombre, telefono);
    const compraId = await comprar(g, p, id);
    return { id, compraId, paqueteId: p };
  }

  const clase = (g: Gym, fecha: string, hora = '18:00', extra: { cupo?: number; disciplinaId?: string } = {}) =>
    s.h.prisma.clase.create({
      data: {
        tenantId: g.tenant.id,
        disciplinaId: extra.disciplinaId ?? g.disciplina.id,
        inicio: instanteEnMexico(fecha, hora),
        duracionMinutos: 50,
        cupo: extra.cupo ?? 10,
        instructor: 'Diego',
      },
    });

  const reservar = (g: Gym, socioId: string, claseId: string, rol: Rol = 'OPERADOR', clave = llave()) =>
    g.api(rol).post('/gimnasio/reservaciones', { socioId, claseId, llave: clave });
  const cancelar = (g: Gym, id: string, rol: Rol = 'OPERADOR', cuerpo: object = {}) =>
    g.api(rol).post(`/gimnasio/reservaciones/${id}/cancelar`, cuerpo);
  const detalle = async (g: Gym, id: string) => {
    const res = await g.api('OPERADOR').get(`/gimnasio/socios/${id}`);
    expect(res.status).toBe(200);
    return res.body;
  };
  const compraDe = (id: string) => s.h.prisma.compraPaquete.findUniqueOrThrow({ where: { id } });
  const claseDe = (id: string) => s.h.prisma.clase.findUniqueOrThrow({ where: { id } });
  const activas = (claseId: string) => s.h.prisma.reservacion.count({ where: { claseId, estado: 'ACTIVA' } });
  const editarClase = (g: Gym, id: string, cuerpo: object, rol: Rol = 'DUENO') =>
    g.api(rol).patch(`/gimnasio/clases/${id}`).send({
      disciplinaId: g.disciplina.id, instructor: 'Diego', cupo: 10, duracionMinutos: 50, hora: '18:00', alcance: 'SOLO', ...cuerpo,
    });

  it('cada rol hace solo lo suyo: el Operador reserva, cancela y ve la agenda, pero no edita clases ni devuelve tarde', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c = await clase(g, '2026-10-01');
    for (const rol of ROLES) {
      expect([rol, (await g.api(rol).get('/gimnasio/agenda')).status]).toEqual([rol, 200]);
      expect([rol, (await g.api(rol).get('/gimnasio/hoy')).status]).toEqual([rol, 200]);
    }
    const r = await reservar(g, a.id, c.id, 'OPERADOR');
    expect(r.status).toBe(201);
    const op = g.api('OPERADOR');
    // El Operador no edita ni cancela clases, ni ve la agenda de edición.
    expect((await editarClase(g, c.id, {}, 'OPERADOR')).status).toBe(403);
    expect((await op.post(`/gimnasio/clases/${c.id}/cancelar`, { alcance: 'SOLO' })).status).toBe(403);
    expect((await op.get('/gimnasio/clases')).status).toBe(403);
    // Devolver una clase tarde es de Gerente y Dueño.
    expect((await cancelar(g, r.body.reservacion.id, 'OPERADOR', { devolver: true, motivo: 'x' })).status).toBe(403);
    expect((await detalle(g, a.id)).reservaciones[0].estado).toBe('ACTIVA');
    expect((await cancelar(g, r.body.reservacion.id, 'OPERADOR')).status).toBe(201);
  });

  it('menudeo, mayoreo y hotel no pueden usar la agenda ni las reservaciones', async () => {
    for (const tipo of ['RETAIL_B2C', 'RETAIL_B2B', 'HOTEL'] as const) {
      await s.h.prisma.tenant.update({ where: { id: s.base.tenant.id }, data: { tipoStorefront: tipo } });
      const api = apiRol(s.h, s.base, 'DUENO');
      expect([tipo, (await api.get('/gimnasio/agenda')).status]).toEqual([tipo, 403]);
      expect((await api.post('/gimnasio/reservaciones', {})).status).toBe(403);
      expect((await api.post('/gimnasio/reservaciones/x/cancelar', {})).status).toBe(403);
    }
    expect(await s.h.prisma.reservacion.count()).toBe(0);
  });

  it('reservar descuenta una clase y toma el lugar en una sola acción; una segunda vez la misma clase se rechaza', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c = await clase(g, '2026-10-01');
    const r = await reservar(g, a.id, c.id);
    expect(r.status).toBe(201);
    expect(r.body.reservacion).toMatchObject({ disciplina: 'TRX', fecha: '2026-10-01', hora: '18:00', estado: 'ACTIVA', clasesRestantes: 7 });
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    expect((await claseDe(c.id)).ocupados).toBe(1);
    const otra = await reservar(g, a.id, c.id);
    expect([otra.status, otra.body.code]).toEqual([409, 'YA_RESERVADA']);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    expect((await claseDe(c.id)).ocupados).toBe(1);
  });

  it('doble toque: dos intentos a la vez con la misma llave son una sola reservación', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c = await clase(g, '2026-10-01');
    const clave = llave();
    const [uno, dos] = await Promise.all([reservar(g, a.id, c.id, 'OPERADOR', clave), reservar(g, a.id, c.id, 'OPERADOR', clave)]);
    expect([uno.status, dos.status].every((x) => x === 201 || x === 409)).toBe(true);
    expect([uno.status, dos.status]).toContain(201);
    expect(await s.h.prisma.reservacion.count()).toBe(1);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    expect((await claseDe(c.id)).ocupados).toBe(1);
    // Y reenviarla después devuelve la misma.
    const otra = await reservar(g, a.id, c.id, 'OPERADOR', clave);
    expect(otra.status).toBe(201);
    expect(otra.body.reutilizada).toBe(true);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
  });

  it('último lugar: de dos personas a la vez una reserva y la otra recibe «Esta clase se acaba de llenar» sin cambiar su saldo', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const c = await clase(g, '2026-10-01', '18:00', { cupo: 1 });
    const [ra, rb] = await Promise.all([reservar(g, a.id, c.id), reservar(g, b.id, c.id, 'GERENTE')]);
    const estados = [ra.status, rb.status].sort();
    expect(estados).toEqual([201, 409]);
    const perdedora = ra.status === 409 ? ra : rb;
    expect(perdedora.body.code).toBe('CLASE_LLENA');
    expect(perdedora.body.message).toBe('Esta clase se acaba de llenar');
    const saldos = [(await compraDe(a.compraId)).clasesUsadas, (await compraDe(b.compraId)).clasesUsadas].sort();
    expect(saldos).toEqual([0, 1]);
    expect(await activas(c.id)).toBe(1);
    expect((await claseDe(c.id)).ocupados).toBe(1);
  });

  it('muchos a la vez por pocos lugares: nunca hay más reservaciones que cupo y cada saldo cuadra', async () => {
    const g = await gimnasio();
    const socios: Awaited<ReturnType<typeof socioConPaquete>>[] = [];
    for (let i = 0; i < 6; i++) socios.push(await socioConPaquete(g, `Socio ${i}`, `55000000${10 + i}`));
    const c = await clase(g, '2026-10-01', '18:00', { cupo: 3 });
    const res = await Promise.all(socios.map((x) => reservar(g, x.id, c.id)));
    expect(res.filter((x) => x.status === 201)).toHaveLength(3);
    expect(res.filter((x) => x.status === 409).every((x) => x.body.code === 'CLASE_LLENA')).toBe(true);
    expect(await activas(c.id)).toBe(3);
    expect((await claseDe(c.id)).ocupados).toBe(3);
    const usadas = await Promise.all(socios.map(async (x) => (await compraDe(x.compraId)).clasesUsadas));
    expect(usadas.reduce((n, u) => n + u, 0)).toBe(3);
  });

  it('bajar el cupo por debajo de lo reservado se rechaza, también si alguien reserva a la vez', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const c = await clase(g, '2026-10-01', '18:00', { cupo: 3 });
    expect((await reservar(g, a.id, c.id)).status).toBe(201);
    expect((await reservar(g, b.id, c.id)).status).toBe(201);
    const rechazo = await editarClase(g, c.id, { cupo: 1 });
    expect([rechazo.status, rechazo.body.message]).toEqual([409, expect.stringMatching(/cupo no puede ser menor/)]);
    expect((await claseDe(c.id)).cupo).toBe(3);
    // A la vez: la clase tiene 2 y se baja el cupo a 2 mientras otra persona reserva; nunca queda cupo < ocupados.
    for (let i = 0; i < 4; i++) {
      const x = await socioConPaquete(g, `Carrera ${i}`, `55900000${10 + i}`);
      const d = await clase(g, '2026-10-02', `1${i}:00`, { cupo: 5 });
      const y = await socioConPaquete(g, `Otro ${i}`, `55800000${10 + i}`);
      expect((await reservar(g, y.id, d.id)).status).toBe(201);
      const [ed, rv] = await Promise.all([editarClase(g, d.id, { cupo: 1, hora: `1${i}:00` }), reservar(g, x.id, d.id)]);
      const fila = await claseDe(d.id);
      expect(fila.ocupados).toBeLessThanOrEqual(fila.cupo);
      expect(fila.ocupados).toBe(await activas(d.id));
      // Si la edición ganó, la reserva se rechazó por llena; si la reserva ganó, la edición se rechazó.
      expect([[ed.status, rv.status].join('/')]).toEqual([expect.stringMatching(/^(200\/409|409\/201)$/)]);
    }
  });

  it('editar la clase y reservar a la vez no se pisan ni se bloquean', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c = await clase(g, '2026-10-01');
    const [ed, rv] = await Promise.all([editarClase(g, c.id, { instructor: 'Marcela', cupo: 12 }), reservar(g, a.id, c.id)]);
    expect([ed.status, rv.status]).toEqual([200, 201]);
    const fila = await claseDe(c.id);
    expect([fila.instructor, fila.cupo, fila.ocupados]).toEqual(['Marcela', 12, 1]);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
  });

  it('ventana: de hoy a 7 días después (8 días) y hasta que empieza la clase', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111', null);
    const ok7 = await clase(g, '2026-10-07', '23:30');
    const dia8 = await clase(g, '2026-10-08', '06:00');
    const empezada = await clase(g, HOY, '09:00');
    const hoyTarde = await clase(g, HOY, '20:00');
    expect((await reservar(g, a.id, ok7.id)).status).toBe(201);
    const fuera = await reservar(g, a.id, dia8.id);
    expect([fuera.status, fuera.body.code]).toEqual([409, 'FUERA_DE_VENTANA']);
    const pasada = await reservar(g, a.id, empezada.id);
    expect([pasada.status, pasada.body.code]).toEqual([409, 'CLASE_EMPEZADA']);
    expect((await reservar(g, a.id, hoyTarde.id)).status).toBe(201);
    const cancelada = await clase(g, '2026-10-02');
    await s.h.prisma.clase.update({ where: { id: cancelada.id }, data: { canceladaAt: new Date() } });
    expect((await reservar(g, a.id, cancelada.id)).body.code).toBe('CLASE_CANCELADA');
    // La agenda muestra solo esos 8 días.
    const agenda = (await g.api('OPERADOR').get('/gimnasio/agenda')).body;
    expect(agenda.hasta).toBe('2026-10-07');
    expect(agenda.clases.map((x: { id: string }) => x.id)).not.toContain(dia8.id);
    expect(agenda.clases.map((x: { id: string }) => x.id)).toContain(ok7.id);
  });

  it('el día de la clase es el de Ciudad de México: a las 23:30 del día 7 todavía se puede reservar', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    // 2026-10-07 23:30 en México es 2026-10-08 05:30 UTC.
    const c = await clase(g, '2026-10-07', '23:30');
    expect(c.inicio.toISOString()).toBe('2026-10-08T05:30:00.000Z');
    expect((await reservar(g, a.id, c.id)).status).toBe(201);
  });

  it('solo dentro de la vigencia: una clase después del vencimiento se rechaza aunque haya un paquete en cola, y dice cuándo podrá reservar', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    await comprar(g, p, id); // activo: 30 sep al 29 oct
    const cola = await comprar(g, p, id); // en cola
    ya('2026-10-25T16:00:00.000Z');
    const antes = await clase(g, '2026-10-28');
    const despues = await clase(g, '2026-10-30');
    const ok = await reservar(g, id, antes.id);
    expect(ok.status).toBe(201);
    const tarde = await reservar(g, id, despues.id);
    expect([tarde.status, tarde.body.code]).toEqual([409, 'CLASE_FUERA_DE_VIGENCIA']);
    expect(tarde.body.message).toMatch(/29 de octubre de 2026/);
    expect(tarde.body.message).toMatch(/30 de octubre de 2026/);
    expect((await compraDe(cola)).inicioDia).toBeNull();
  });

  it('sin paquete, o con el paquete agotado, se rechaza con su propio mensaje', async () => {
    const g = await gimnasio();
    const sin = await socio(g, 'Sin Paquete', '5533333333');
    const c = await clase(g, '2026-10-01');
    const r1 = await reservar(g, sin, c.id);
    expect([r1.status, r1.body.code]).toEqual([409, 'SIN_PAQUETE']);
    const uno = await socioConPaquete(g, 'Con Una', '5544444444', 1);
    const c2 = await clase(g, '2026-10-02');
    expect((await reservar(g, uno.id, c.id)).status).toBe(201);
    const r2 = await reservar(g, uno.id, c2.id);
    expect([r2.status, r2.body.code]).toEqual([409, 'SIN_SALDO']);
    expect(r2.body.message).toBe('No le quedan clases en su paquete.');
  });

  it('dos clases a la misma hora: no se reservan las dos, de cualquier disciplina, y a otra hora sí', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c1 = await clase(g, '2026-10-01', '18:00');
    const c2 = await clase(g, '2026-10-01', '18:00', { disciplinaId: g.otraDisciplina.id });
    const c3 = await clase(g, '2026-10-01', '19:00');
    expect((await reservar(g, a.id, c1.id)).status).toBe(201);
    const r = await reservar(g, a.id, c2.id);
    expect([r.status, r.body.code]).toEqual([409, 'MISMA_HORA']);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    expect((await reservar(g, a.id, c3.id)).status).toBe(201);
    // Cancelar la primera libera la hora.
    const [primera] = await s.h.prisma.reservacion.findMany({ where: { claseId: c1.id } });
    expect((await cancelar(g, primera.id)).status).toBe(201);
    expect((await reservar(g, a.id, c2.id)).status).toBe(201);
  });

  it('sin tope diario: el saldo es el límite (cuatro clases el mismo día, a horas distintas)', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    for (const h of ['16:00', '17:00', '18:00', '19:00'])
      expect((await reservar(g, a.id, (await clase(g, '2026-10-01', h)).id)).status).toBe(201);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(4);
  });

  it('cancelar y volver a reservar la misma clase se puede (una sola fila, el historial en los movimientos)', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c = await clase(g, '2026-10-05');
    const r1 = await reservar(g, a.id, c.id);
    expect((await cancelar(g, r1.body.reservacion.id)).status).toBe(201);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(0);
    expect((await claseDe(c.id)).ocupados).toBe(0);
    const r2 = await reservar(g, a.id, c.id);
    expect(r2.status).toBe(201);
    expect(await s.h.prisma.reservacion.count()).toBe(1);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    const tipos = (await s.h.prisma.movimientoClases.findMany({ orderBy: { createdAt: 'asc' } })).map((m) => m.tipo);
    expect(tipos).toEqual(['DESCUENTO', 'DEVOLUCION', 'DESCUENTO']);
  });

  it('con dos paquetes vigentes se cobra el más antiguo; al llegar el saldo a 0 la cola entra ese mismo día', async () => {
    const g = await gimnasio();
    const p2 = await paquete(g, { nombre: 'Paquete 2', clases: 2 });
    const p8 = await paquete(g, { nombre: 'Paquete 8', clases: 8 });
    const id = await socio(g);
    const viejo = await comprar(g, p2, id);
    jest.setSystemTime(Date.now() + 60_000); // dos compras en el mismo instante no tienen un «más antiguo»
    const cola = await comprar(g, p8, id);
    const c1 = await clase(g, '2026-10-01', '10:00');
    const c2 = await clase(g, '2026-10-01', '11:00');
    const c3 = await clase(g, '2026-10-01', '12:00');
    const r1 = await reservar(g, id, c1.id);
    expect((await compraDe(cola)).inicioDia).toBeNull(); // aún le queda 1 al activo
    const r2 = await reservar(g, id, c2.id);
    expect(r2.status).toBe(201);
    // El saldo del activo llegó a 0: la cola empieza hoy (su día 1 es hoy).
    expect((await compraDe(cola)).inicioDia?.toISOString().slice(0, 10)).toBe(HOY);
    // Y con reservaciones por venir no aparece «Sin clases».
    expect((await detalle(g, id)).estado).not.toBe('SIN_CLASES');
    // Se devuelve una clase del paquete viejo: ahora hay dos vigentes con saldo y se cobra el más antiguo.
    expect((await cancelar(g, r1.body.reservacion.id)).status).toBe(201);
    expect((await compraDe(viejo)).clasesUsadas).toBe(1);
    const r3 = await reservar(g, id, c3.id);
    expect(r3.status).toBe(201);
    const fila = await s.h.prisma.reservacion.findUniqueOrThrow({ where: { id: r3.body.reservacion.id } });
    expect(fila.compraId).toBe(viejo);
    expect((await compraDe(viejo)).clasesUsadas).toBe(2);
    expect((await compraDe(cola)).clasesUsadas).toBe(0);
  });

  it('«Sin clases» solo con saldo 0 y sin reservaciones por venir', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111', 1);
    const c = await clase(g, '2026-10-01');
    const r = await reservar(g, a.id, c.id);
    expect((await detalle(g, a.id)).estado).toBe('ACTIVO');
    expect((await g.api('OPERADOR').get('/gimnasio/socios')).body.socios[0].estado).toBe('ACTIVO');
    // Con la clase ya cancelada tarde (se pierde) y sin saldo, sí.
    ya('2026-10-01T05:00:00.000Z'); // 30 sep 23:00 México: faltan 19 h; se cancela con devolución, así que se mueve el límite:
    await g.api('DUENO').patch('/gimnasio/ajustes').send({ nombre: 'Gimnasio', horasCancelacion: 24 });
    expect((await cancelar(g, r.body.reservacion.id)).body.devuelta).toBe(false);
    expect((await detalle(g, a.id)).estado).toBe('SIN_CLASES');
  });

  it('cancelar con N horas: exactamente N horas se devuelve, con menos se pierde (se libera el lugar) y ya empezada no se cancela', async () => {
    const g = await gimnasio(); // N = 12
    const a = await socioConPaquete(g);
    const exacta = await clase(g, HOY, '22:00'); // 12 h exactas desde las 10:00
    const menos = await clase(g, HOY, '21:59'); // 11 h 59 min
    const re = await reservar(g, a.id, exacta.id);
    const rm = await reservar(g, a.id, menos.id);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(2);
    const cm = await cancelar(g, rm.body.reservacion.id);
    expect([cm.status, cm.body.devuelta]).toEqual([201, false]);
    expect(cm.body.reservacion.estado).toBe('CANCELADA_PERDIDA');
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(2);
    expect((await claseDe(menos.id)).ocupados).toBe(0);
    const ce = await cancelar(g, re.body.reservacion.id);
    expect([ce.status, ce.body.devuelta]).toEqual([201, true]);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    // Una clase que ya empezó no se cancela.
    const otra = await clase(g, '2026-10-01', '10:00');
    const ro = await reservar(g, a.id, otra.id);
    ya('2026-10-01T16:00:00.000Z');
    const tarde = await cancelar(g, ro.body.reservacion.id, 'DUENO', { devolver: true, motivo: 'x' });
    expect([tarde.status, tarde.body.code]).toEqual([409, 'CLASE_EMPEZADA']);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(2);
  });

  it('Gerente y Dueño devuelven una clase tardía con motivo; el Operador no puede y sin motivo se rechaza', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c1 = await clase(g, HOY, '15:00');
    const c2 = await clase(g, HOY, '16:00');
    const c3 = await clase(g, HOY, '17:00');
    const r1 = await reservar(g, a.id, c1.id);
    const r2 = await reservar(g, a.id, c2.id);
    const r3 = await reservar(g, a.id, c3.id);
    expect((await cancelar(g, r1.body.reservacion.id, 'OPERADOR', { devolver: true, motivo: 'Se lo pidió' })).status).toBe(403);
    expect((await cancelar(g, r1.body.reservacion.id, 'GERENTE', { devolver: true })).status).toBe(400);
    expect((await cancelar(g, r1.body.reservacion.id, 'GERENTE', { devolver: true, motivo: '   ' })).status).toBe(400);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(3);
    const ok = await cancelar(g, r1.body.reservacion.id, 'GERENTE', { devolver: true, motivo: 'Fue una emergencia' });
    expect([ok.status, ok.body.devuelta, ok.body.indulto]).toEqual([201, true, true]);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(2);
    const fila = await s.h.prisma.reservacion.findUniqueOrThrow({ where: { id: r1.body.reservacion.id } });
    expect([fila.resultado, fila.motivo, fila.canceladaPorId]).toEqual(['DEVUELTA', 'Fue una emergencia', g.usuarios.GERENTE.id]);
    expect((await cancelar(g, r2.body.reservacion.id, 'DUENO', { devolver: true, motivo: 'Cortesía' })).body.devuelta).toBe(true);
    // El Operador cancela con la misma regla y sin indulto: se pierde.
    const op = await cancelar(g, r3.body.reservacion.id, 'OPERADOR');
    expect([op.body.devuelta, op.body.reservacion.estado]).toEqual([false, 'CANCELADA_PERDIDA']);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    // Una reservación ya cancelada no se cancela otra vez (no devuelve dos veces).
    expect((await cancelar(g, r1.body.reservacion.id, 'GERENTE', { devolver: true, motivo: 'otra vez' })).status).toBe(409);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
  });

  it('N es el valor de Ajustes en el momento de cancelar', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c = await clase(g, HOY, '20:00'); // 10 horas
    const r = await reservar(g, a.id, c.id);
    expect((await detalle(g, a.id)).reservaciones[0]).toMatchObject({ devolveria: false, horasCancelacion: 12 });
    await g.api('DUENO').patch('/gimnasio/ajustes').send({ nombre: 'Gimnasio', horasCancelacion: 6 });
    expect((await detalle(g, a.id)).reservaciones[0]).toMatchObject({ devolveria: true, horasCancelacion: 6 });
    expect((await cancelar(g, r.body.reservacion.id)).body.devuelta).toBe(true);
  });

  it('cambiar día u hora de una clase con reservaciones pide confirmar y deja «cancelación libre»; instructor o disciplina no', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const c = await clase(g, HOY, '20:00');
    await reservar(g, a.id, c.id);
    await reservar(g, b.id, c.id);
    // Instructor o disciplina: sin confirmación y sin tocar las reservaciones.
    expect((await editarClase(g, c.id, { hora: '20:00', instructor: 'Marcela', disciplinaId: g.otraDisciplina.id })).status).toBe(200);
    expect(await s.h.prisma.reservacion.count({ where: { cancelacionLibre: true } })).toBe(0);
    // Hora: pide confirmación con cuántas hay.
    const pide = await editarClase(g, c.id, { hora: '21:00' });
    expect([pide.status, pide.body.code, pide.body.reservaciones]).toEqual([409, 'CAMBIO_CON_RESERVACIONES', 2]);
    expect(instanteEnMexico(HOY, '20:00').getTime()).toBe((await claseDe(c.id)).inicio.getTime());
    const sigue = await editarClase(g, c.id, { hora: '21:00', confirmarReservaciones: true });
    expect(sigue.status).toBe(200);
    expect(await s.h.prisma.reservacion.count({ where: { cancelacionLibre: true } })).toBe(2);
    // Cancelación libre: aunque falten 3 horas devuelve (con el límite normal sería tarde).
    const [ra] = await s.h.prisma.reservacion.findMany({ where: { socioId: a.id } });
    ya('2026-09-30T22:00:00.000Z'); // 16:00 México: la clase es a las 21:00
    const libre = await cancelar(g, ra.id);
    expect([libre.status, libre.body.devuelta]).toEqual([201, true]);
    // Cambiar el día también pide confirmar.
    const d = await clase(g, '2026-10-02', '18:00');
    await reservar(g, b.id, d.id);
    expect((await editarClase(g, d.id, { fecha: '2026-10-03' })).body.code).toBe('CAMBIO_CON_RESERVACIONES');
    expect((await editarClase(g, d.id, { fecha: '2026-10-03', confirmarReservaciones: true })).status).toBe(200);
  });

  it('cancelar la clase devuelve la clase a cada socio, libera los lugares y amplía la vigencia hasta el 7.º día después', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    ya('2026-10-25T16:00:00.000Z'); // el paquete vence el 29 de octubre
    const c = await clase(g, '2026-10-28');
    await reservar(g, a.id, c.id);
    await reservar(g, b.id, c.id);
    const res = await g.api('GERENTE').post(`/gimnasio/clases/${c.id}/cancelar`, { alcance: 'SOLO' });
    expect([res.status, res.body.devueltas]).toEqual([201, 2]);
    for (const x of [a, b]) {
      const compra = await compraDe(x.compraId);
      expect(compra.clasesUsadas).toBe(0);
      expect(compra.extendidaHasta?.toISOString().slice(0, 10)).toBe('2026-11-04');
      expect(compra.vigenciaDias).toBe(30);
      const d = await detalle(g, x.id);
      expect(d.activa).toMatchObject({ finDia: '2026-11-04', vigenciaExtendidaHasta: '2026-11-04', vigenciaDias: 30 });
      expect(d.reservaciones[0].estado).toBe('CLASE_CANCELADA');
    }
    expect((await claseDe(c.id)).ocupados).toBe(0);
    // Sigue vigente el 3 de noviembre y ya no el 5.
    ya('2026-11-04T16:00:00.000Z');
    expect((await detalle(g, a.id)).activa.estado).toBe('CONFIRMADA');
    ya('2026-11-05T16:00:00.000Z');
    expect((await detalle(g, a.id)).activa).toBeNull();
  });

  it('con varias clases canceladas manda la fecha mayor y no se acorta; si ya vence después no cambia', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    ya('2026-10-25T16:00:00.000Z');
    const c26 = await clase(g, '2026-10-26');
    const c28 = await clase(g, '2026-10-28');
    const c21 = await clase(g, '2026-10-27', '09:00'); // 27 + 7 = 3 nov
    for (const c of [c28, c26, c21]) expect((await reservar(g, a.id, c.id)).status).toBe(201);
    for (const c of [c28, c26, c21]) await g.api('DUENO').post(`/gimnasio/clases/${c.id}/cancelar`, { alcance: 'SOLO' });
    expect((await compraDe(a.compraId)).extendidaHasta?.toISOString().slice(0, 10)).toBe('2026-11-04');
    // Una clase lejana del vencimiento no amplía nada.
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const lejos = await clase(g, '2026-10-27', '09:00');
    await reservar(g, b.id, lejos.id);
    ya('2026-10-01T16:00:00.000Z');
    const fin = await compraDe(b.compraId);
    expect(fin.inicioDia?.toISOString().slice(0, 10)).toBe('2026-10-25'); // lo compró el 25: vence el 23 de noviembre
    await g.api('DUENO').post(`/gimnasio/clases/${lejos.id}/cancelar`, { alcance: 'SOLO' });
    expect((await compraDe(b.compraId)).extendidaHasta).toBeNull();
  });

  it('cancelar «esta y las siguientes» de una serie devuelve cada clase y amplía; la clase vuelve al paquete que ya no es el activo', async () => {
    const g = await gimnasio();
    const p2 = await paquete(g, { nombre: 'Paquete 2', clases: 2 });
    const p8 = await paquete(g, { nombre: 'Paquete 8', clases: 8 });
    const id = await socio(g);
    const viejo = await comprar(g, p2, id);
    jest.setSystemTime(Date.now() + 60_000);
    const nuevo = await comprar(g, p8, id);
    const serie = await g.api('DUENO').post('/gimnasio/clases', {
      disciplinaId: g.disciplina.id, instructor: 'Diego', cupo: 10, duracionMinutos: 50, hora: '18:00',
      fecha: '2026-10-01', dias: [4, 5], periodo: 'UNA_SEMANA',
    });
    expect(serie.status).toBe(201);
    const clases = await s.h.prisma.clase.findMany({ orderBy: { inicio: 'asc' } });
    expect(clases.length).toBeGreaterThanOrEqual(2);
    expect((await reservar(g, id, clases[0].id)).status).toBe(201);
    expect((await reservar(g, id, clases[1].id)).status).toBe(201);
    // El paquete viejo se agotó, el nuevo entró.
    expect((await compraDe(viejo)).clasesUsadas).toBe(2);
    expect((await compraDe(nuevo)).inicioDia).not.toBeNull();
    const res = await g.api('DUENO').post(`/gimnasio/clases/${clases[0].id}/cancelar`, { alcance: 'SIGUIENTES' });
    expect([res.status, res.body.devueltas]).toEqual([201, 2]);
    // Las dos clases vuelven al paquete al que se cobraron (el viejo, que ya no es el activo) y ahí se gastan primero.
    expect((await compraDe(viejo)).clasesUsadas).toBe(0);
    const otra = await clase(g, '2026-10-03', '12:00');
    const r = await reservar(g, id, otra.id);
    expect((await s.h.prisma.reservacion.findUniqueOrThrow({ where: { id: r.body.reservacion.id } })).compraId).toBe(viejo);
  });

  it('si la cancelación se corta a la mitad, repetirla completa lo que falta sin devolver ni ampliar dos veces', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    ya('2026-10-25T16:00:00.000Z');
    const c = await clase(g, '2026-10-28');
    await reservar(g, a.id, c.id);
    await reservar(g, b.id, c.id);
    // Se marcó la clase, pero el proceso se cortó antes de liquidar a nadie.
    await s.h.prisma.clase.update({ where: { id: c.id }, data: { canceladaAt: new Date() } });
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(1);
    // Abrir la ficha de Ana completa lo suyo (a mitad: Beto sigue pendiente).
    expect((await detalle(g, a.id)).reservaciones[0].estado).toBe('CLASE_CANCELADA');
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(0);
    expect((await compraDe(b.compraId)).clasesUsadas).toBe(1);
    // Repetir la cancelación completa lo que falta y no vuelve a devolverle nada a Ana.
    const rep = await g.api('DUENO').post(`/gimnasio/clases/${c.id}/cancelar`, { alcance: 'SOLO' });
    expect([rep.status, rep.body.devueltas]).toEqual([201, 1]);
    for (const x of [a, b]) {
      expect((await compraDe(x.compraId)).clasesUsadas).toBe(0);
      expect((await compraDe(x.compraId)).extendidaHasta?.toISOString().slice(0, 10)).toBe('2026-11-04');
    }
    expect(await s.h.prisma.movimientoClases.count({ where: { tipo: 'DEVOLUCION' } })).toBe(2);
    expect(await s.h.prisma.movimientoClases.count({ where: { tipo: 'EXTENSION' } })).toBe(2);
    expect((await claseDe(c.id)).ocupados).toBe(0);
    // Una tercera vez ya no hay nada que hacer.
    expect((await g.api('DUENO').post(`/gimnasio/clases/${c.id}/cancelar`, { alcance: 'SOLO' })).status).toBe(409);
    expect((await compraDe(a.compraId)).clasesUsadas).toBe(0);
  });

  it('Deshacer lo bloquea cualquier reservación activa (también con Ilimitado); las canceladas con devolución no estorban', async () => {
    const g = await gimnasio();
    const lim = await socioConPaquete(g, 'Limitado', '5511111111');
    const ili = await socioConPaquete(g, 'Ilimitado', '5522222222', null);
    const c = await clase(g, '2026-10-01');
    const rl = await reservar(g, lim.id, c.id);
    const ri = await reservar(g, ili.id, c.id);
    expect((await compraDe(ili.compraId)).clasesUsadas).toBe(0); // Ilimitado no descuenta
    for (const x of [lim, ili]) {
      const res = await g.api('GERENTE').post(`/gimnasio/compras/${x.compraId}/deshacer`, { motivo: 'error' });
      expect([x.id, res.status]).toEqual([x.id, 409]);
    }
    await cancelar(g, rl.body.reservacion.id);
    await cancelar(g, ri.body.reservacion.id);
    for (const x of [lim, ili]) {
      const res = await g.api('GERENTE').post(`/gimnasio/compras/${x.compraId}/deshacer`, { motivo: 'error' });
      expect([x.id, res.status]).toEqual([x.id, 201]);
    }
  });

  it('Anular cancela las reservaciones futuras y libera sus lugares', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c1 = await clase(g, '2026-10-01', '17:00');
    const c2 = await clase(g, '2026-10-02', '17:00');
    await reservar(g, a.id, c1.id);
    await reservar(g, a.id, c2.id);
    expect(await activas(c1.id)).toBe(1);
    const res = await g.api('DUENO').post(`/gimnasio/compras/${a.compraId}/anular`, { motivo: 'Reembolso en efectivo' });
    expect(res.status).toBe(201);
    expect(await activas(c1.id)).toBe(0);
    expect(await activas(c2.id)).toBe(0);
    expect((await claseDe(c1.id)).ocupados).toBe(0);
    expect((await claseDe(c2.id)).ocupados).toBe(0);
    const filas = await s.h.prisma.reservacion.findMany();
    expect(filas.every((f) => f.estado === 'CANCELADA' && f.resultado === 'COMPRA_ANULADA')).toBe(true);
    // Con la compra anulada ya no hay paquete para reservar.
    expect((await reservar(g, a.id, c1.id)).body.code).toBe('SIN_PAQUETE');
  });

  it('agenda: de solo lectura y marca las clases que ese socio ya reservó', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c1 = await clase(g, '2026-10-01');
    const c2 = await clase(g, '2026-10-02');
    await reservar(g, a.id, c1.id);
    const agenda = (await g.api('OPERADOR').get(`/gimnasio/agenda?socioId=${a.id}`)).body;
    const por = Object.fromEntries(agenda.clases.map((c: { id: string; reservadaPorSocio: boolean }) => [c.id, c.reservadaPorSocio]));
    expect(por).toEqual({ [c1.id]: true, [c2.id]: false });
    expect(agenda.clases[0]).toMatchObject({ ocupados: 1, cupo: 10 });
    const hoy = (await g.api('OPERADOR').get('/gimnasio/hoy')).body;
    expect(hoy.clases).toEqual([]);
  });

  it('aislamiento: no se reserva con el socio o la clase de otro gimnasio', async () => {
    const g = await gimnasio();
    const otro = await gimnasio('otro-gimnasio');
    const a = await socioConPaquete(g);
    const c = await clase(g, '2026-10-01');
    const cOtro = await clase(otro, '2026-10-01');
    expect((await reservar(otro, a.id, cOtro.id)).status).toBe(404);
    expect((await reservar(g, a.id, cOtro.id)).status).toBe(404);
    expect((await reservar(otro, a.id, c.id)).status).toBe(404);
    expect(await s.h.prisma.reservacion.count()).toBe(0);
    const r = await reservar(g, a.id, c.id);
    expect((await cancelar(otro, r.body.reservacion.id)).status).toBe(404);
  });

  it('al guardar una clase (suelta o serie) con otra de la misma disciplina a esa hora avisa sin bloquear', async () => {
    const g = await gimnasio();
    await clase(g, '2026-10-02', '18:00');
    const cuerpo = { disciplinaId: g.disciplina.id, instructor: 'Diego', cupo: 10, duracionMinutos: 50, hora: '18:00', fecha: '2026-10-02' };
    const aviso = await g.api().post('/gimnasio/clases', cuerpo);
    expect([aviso.status, aviso.body.code, aviso.body.message]).toEqual([409, 'CLASE_MISMA_HORA', 'Ya hay una clase a esa hora, ¿crear otra?']);
    expect(await s.h.prisma.clase.count()).toBe(1);
    expect((await g.api().post('/gimnasio/clases', { ...cuerpo, confirmarMismaHora: true })).status).toBe(201);
    // Otra disciplina a la misma hora no avisa; una serie que cae en una clase existente sí.
    expect((await g.api().post('/gimnasio/clases', { ...cuerpo, disciplinaId: g.otraDisciplina.id })).status).toBe(201);
    const serie = { ...cuerpo, fecha: '2026-10-01', dias: [4, 5], periodo: 'UNA_SEMANA' };
    expect((await g.api().post('/gimnasio/clases', serie)).body.code).toBe('CLASE_MISMA_HORA');
    expect((await g.api().post('/gimnasio/clases', { ...serie, confirmarMismaHora: true })).status).toBe(201);
  });

  it('Hoy trae las reservaciones y la ocupación de cada clase', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const c = await clase(g, HOY, '20:00', { cupo: 4 });
    await reservar(g, a.id, c.id);
    await reservar(g, b.id, c.id);
    const hoy = (await g.api('OPERADOR').get('/gimnasio/hoy')).body;
    expect(hoy.clases).toHaveLength(1);
    expect(hoy.clases[0]).toMatchObject({ ocupados: 2, cupo: 4 });
    expect(hoy.clases[0].reservaciones.map((r: { socio: string }) => r.socio).sort()).toEqual(['Ana', 'Beto']);
  });

  it('la ficha del socio lista sus reservaciones con su estado', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g);
    const c1 = await clase(g, '2026-10-01', '17:00');
    const c2 = await clase(g, '2026-10-02', '17:00');
    await reservar(g, a.id, c1.id);
    const r2 = await reservar(g, a.id, c2.id);
    await cancelar(g, r2.body.reservacion.id);
    const d = await detalle(g, a.id);
    expect(d.reservaciones.map((r: { estado: string }) => r.estado)).toEqual(['ACTIVA', 'CANCELADA_DEVUELTA']);
    expect(d.reservaciones[0]).toMatchObject({ disciplina: 'TRX', fecha: '2026-10-01', hora: '17:00', puedeCancelar: true, devolveria: true });
  });
});
