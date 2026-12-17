import { tokenFor } from './auth';
import { auth, usarSuite } from './helpers';
import { instanteEnMexico } from '../../src/common/horario';
import { CierreListasService } from '../../src/gimnasio/cierre-listas.service';

// Gimnasio, etapa 3b (Pase de lista y cierre automático, docs/gimnasio.md). Reloj fijo: miércoles 2026-09-30 10:00 CDMX.
describe('Gimnasio · pase de lista', () => {
  const s = usarSuite();
  const ROLES = ['DUENO', 'GERENTE', 'OPERADOR'] as const;
  type Rol = (typeof ROLES)[number];
  const HOY = '2026-09-30';
  const en = (fecha: string, hora: string) => jest.setSystemTime(instanteEnMexico(fecha, hora));
  let n = 0;
  const llave = () => `llave-${(n += 1)}-${Math.random().toString(36).slice(2)}`;

  async function gimnasio(slug = 'gimnasio-prueba') {
    const tenant = await s.h.prisma.tenant.create({
      data: { slug, nombre: 'Gimnasio', tipoStorefront: 'GIMNASIO', botApiKey: `llave-${slug}` },
    });
    const usuarios = {} as Record<Rol, { id: string; email: string }>;
    for (const rol of ROLES)
      usuarios[rol] = await s.h.prisma.user.create({
        data: { tenantId: tenant.id, nombre: `U ${rol}`, email: `${rol}@${slug}.test`, passwordHash: 'x', rol },
      });
    const api = (rol: Rol = 'DUENO') => auth(s.h, tokenFor(s.h.jwt, usuarios[rol], tenant.id, rol));
    const disciplina = await s.h.prisma.disciplina.create({ data: { tenantId: tenant.id, nombre: 'TRX' } });
    return { tenant, api, disciplina };
  }
  type Gym = Awaited<ReturnType<typeof gimnasio>>;

  async function socioConPaquete(g: Gym, nombre: string, telefono: string, clases: number | null = 8) {
    const p = await g.api().post('/gimnasio/paquetes', {
      nombre: `Paq ${clases}`, clases, precio: 890, aceptaTarjeta: true, aceptaEfectivo: true,
      limitePorPersona: null, visible: true, masElegido: false,
    });
    const so = await g.api('OPERADOR').post('/gimnasio/socios', { nombre, telefono });
    await g.api('OPERADOR').post('/gimnasio/compras', { paqueteId: p.body.id, socioId: so.body.id, llave: llave() });
    return so.body.id as string;
  }
  const socioSinPaquete = async (g: Gym, nombre: string, telefono: string) =>
    (await g.api('OPERADOR').post('/gimnasio/socios', { nombre, telefono })).body.id as string;

  const clase = (g: Gym, fecha: string, hora = '18:00', cupo = 10) =>
    s.h.prisma.clase.create({
      data: { tenantId: g.tenant.id, disciplinaId: g.disciplina.id, inicio: instanteEnMexico(fecha, hora), duracionMinutos: 50, cupo, instructor: 'Diego' },
    });
  const reservar = async (g: Gym, socioId: string, claseId: string) => {
    const r = await g.api('OPERADOR').post('/gimnasio/reservaciones', { socioId, claseId, llave: llave() });
    expect(r.status).toBe(201);
    return r.body.reservacion.id as string;
  };
  const marcar = (g: Gym, id: string, asistencia: string | null, rol: Rol = 'OPERADOR') =>
    g.api(rol).patch(`/gimnasio/reservaciones/${id}/asistencia`).send({ asistencia });
  const lista = async (g: Gym, claseId: string, rol: Rol = 'DUENO') => {
    const r = await g.api(rol).get(`/gimnasio/clases/${claseId}/lista`);
    expect(r.status).toBe(200);
    return r.body;
  };
  const cerrar = (g: Gym, id: string, rol: Rol = 'OPERADOR') => g.api(rol).post(`/gimnasio/clases/${id}/lista/cerrar`, {});
  const reabrir = (g: Gym, id: string, rol: Rol = 'OPERADOR') => g.api(rol).post(`/gimnasio/clases/${id}/lista/reabrir`, {});
  const agregar = (g: Gym, id: string, socioId: string, rol: Rol = 'OPERADOR') =>
    g.api(rol).post(`/gimnasio/clases/${id}/lista/agregar`, { socioId });
  const compraDe = (socioId: string) => s.h.prisma.compraPaquete.findFirstOrThrow({ where: { socioId } });

  it('marcar: no antes de 1 hora antes de la clase; sí desde entonces, y no mueve el saldo', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const c = await clase(g, HOY, '18:00');
    const r = await reservar(g, a, c.id);
    en(HOY, '16:59');
    const antes = await marcar(g, r, 'ASISTIO');
    expect([antes.status, antes.body.code]).toEqual([409, 'LISTA_NO_ABIERTA']);
    en(HOY, '17:00');
    expect((await marcar(g, r, 'ASISTIO')).status).toBe(200);
    expect((await compraDe(a)).clasesUsadas).toBe(1);
    const l = await lista(g, c.id);
    expect(l.personas[0]).toMatchObject({ asistencia: 'ASISTIO', marcadaPor: 'PERSONA' });
    expect(l.estado).toBe('ABIERTA');
    // Se puede cambiar y dejar sin marcar.
    expect((await marcar(g, r, 'NO_ASISTIO')).status).toBe(200);
    expect((await marcar(g, r, null)).status).toBe(200);
    expect((await lista(g, c.id)).personas[0].asistencia).toBeNull();
  });

  it('una persona marcada no se puede cancelar; sin marca sí', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const c = await clase(g, '2026-10-02', '18:00');
    const r = await reservar(g, a, c.id);
    en('2026-10-02', '17:30');
    await marcar(g, r, 'ASISTIO');
    const x = await g.api('OPERADOR').post(`/gimnasio/reservaciones/${r}/cancelar`, {});
    expect([x.status, x.body.code]).toEqual([409, 'YA_MARCADA']);
    await marcar(g, r, null);
    en('2026-10-01', '09:00');
    expect((await g.api('OPERADOR').post(`/gimnasio/reservaciones/${r}/cancelar`, {})).status).toBe(201);
  });

  it('cerrar a mano: solo desde que empieza; lo sin marcar queda No asistió (sistema); no se marca en lista cerrada', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const c = await clase(g, HOY, '18:00');
    const ra = await reservar(g, a, c.id);
    await reservar(g, b, c.id);
    en(HOY, '17:30');
    expect((await cerrar(g, c.id)).body.code).toBe('CLASE_NO_EMPIEZA');
    en(HOY, '18:05');
    await marcar(g, ra, 'ASISTIO');
    const ok = await cerrar(g, c.id);
    expect([ok.status, ok.body.sinMarcar]).toEqual([201, 1]);
    const l = await lista(g, c.id);
    expect(l.estado).toBe('CERRADA');
    expect(l.personas.find((p: { nombre: string }) => p.nombre === 'Beto')).toMatchObject({ asistencia: 'NO_ASISTIO', marcadaPor: 'SISTEMA' });
    expect((await marcar(g, ra, 'NO_ASISTIO')).body.code).toBe('LISTA_CERRADA');
    expect((await cerrar(g, c.id)).body.code).toBe('LISTA_CERRADA');
  });

  it('reabrir: las marcas del sistema vuelven a sin marcar y las de una persona se conservan', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const c = await clase(g, HOY, '18:00');
    const ra = await reservar(g, a, c.id);
    await reservar(g, b, c.id);
    en(HOY, '18:10');
    await marcar(g, ra, 'NO_ASISTIO');
    await cerrar(g, c.id);
    expect((await reabrir(g, c.id)).status).toBe(201);
    const l = await lista(g, c.id);
    expect(l.estado).toBe('ABIERTA');
    expect(l.personas.find((p: { nombre: string }) => p.nombre === 'Ana')).toMatchObject({ asistencia: 'NO_ASISTIO', marcadaPor: 'PERSONA' });
    expect(l.personas.find((p: { nombre: string }) => p.nombre === 'Beto').asistencia).toBeNull();
    expect((await reabrir(g, c.id)).body.code).toBe('LISTA_ABIERTA');
  });

  it('cierre automático: a las 3 am del día siguiente; con el servidor caído cierra al volver; dos corridas no duplican', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const c = await clase(g, HOY, '18:00');
    const ra = await reservar(g, a, c.id);
    await reservar(g, b, c.id);
    en(HOY, '18:30');
    await marcar(g, ra, 'ASISTIO');
    const cierre = s.h.app.get(CierreListasService);
    en('2026-10-01', '02:59');
    expect((await cierre.cerrarVencidas()).cerradas).toBe(0);
    // «Servidor caído»: la primera corrida llega 3 días tarde.
    en('2026-10-04', '12:00');
    const [r1, r2] = await Promise.all([cierre.cerrarVencidas(), cierre.cerrarVencidas()]);
    expect(r1.cerradas + r2.cerradas).toBe(1);
    expect((await cierre.cerrarVencidas()).cerradas).toBe(0);
    const filas = await s.h.prisma.reservacion.findMany({ where: { claseId: c.id } });
    expect(filas.filter((f) => f.marcadaPor === 'SISTEMA')).toHaveLength(1);
    expect(filas.filter((f) => f.asistencia === 'NO_ASISTIO')).toHaveLength(1);
    expect(filas.filter((f) => f.asistencia === 'ASISTIO')).toHaveLength(1);
    expect((await compraDe(a)).clasesUsadas).toBe(1);
  });

  it('una clase de la 01:00 no se cierra a las 03:00 de su mismo día, sino a las 03:00 del siguiente', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const c = await clase(g, '2026-10-02', '01:00');
    await reservar(g, a, c.id);
    const cierre = s.h.app.get(CierreListasService);
    en('2026-10-02', '04:00');
    expect((await cierre.cerrarVencidas()).cerradas).toBe(0);
    expect((await lista(g, c.id)).estado).toBe('ABIERTA');
    en('2026-10-03', '03:00');
    expect((await lista(g, c.id)).estado).toBe('CERRADA');
    expect((await cierre.cerrarVencidas()).cerradas).toBe(1);
  });

  it('reabierta una lista, vuelve a cerrarse sola en el siguiente corte de las 3 am', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const c = await clase(g, HOY, '18:00');
    await reservar(g, a, c.id);
    const cierre = s.h.app.get(CierreListasService);
    en('2026-10-05', '12:00');
    await cierre.cerrarVencidas();
    expect((await reabrir(g, c.id, 'GERENTE')).status).toBe(201);
    en('2026-10-06', '02:00');
    expect((await cierre.cerrarVencidas()).cerradas).toBe(0);
    en('2026-10-06', '03:01');
    expect((await cierre.cerrarVencidas()).cerradas).toBe(1);
  });

  it('agregar: descuenta una clase; cupo, saldo, misma hora y lista cerrada se rechazan; quitar la devuelve', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const sinSaldo = await socioSinPaquete(g, 'Sin Paquete', '5533333333');
    const c = await clase(g, HOY, '18:00', 2);
    const otra = await clase(g, HOY, '18:00');
    en(HOY, '18:10');
    // Sin paquete: rechazado con motivo claro.
    const sp = await agregar(g, c.id, sinSaldo);
    expect([sp.status, sp.body.code]).toEqual([409, 'SIN_PAQUETE']);
    // Agrega aunque la clase ya empezó.
    const ag = await agregar(g, c.id, a);
    expect(ag.status).toBe(201);
    expect((await compraDe(a)).clasesUsadas).toBe(1);
    expect((await s.h.prisma.clase.findUniqueOrThrow({ where: { id: c.id } })).ocupados).toBe(1);
    expect((await lista(g, c.id)).personas[0].agregadaEnRecepcion).toBe(true);
    // Misma hora en otra clase.
    expect((await agregar(g, otra.id, a)).body.code).toBe('MISMA_HORA');
    // Ya está en la lista.
    expect((await agregar(g, c.id, a)).body.code).toBe('YA_RESERVADA');
    // Cupo.
    const b = await socioConPaquete(g, 'Beto', '5522222222');
    const d = await socioConPaquete(g, 'Dora', '5544444444');
    expect((await agregar(g, c.id, b)).status).toBe(201);
    expect((await agregar(g, c.id, d)).body.code).toBe('CLASE_LLENA');
    expect((await compraDe(d)).clasesUsadas).toBe(0);
    // Quitar: devuelve la clase y libera el lugar.
    const reservacionId = ag.body.id as string;
    expect((await g.api('OPERADOR').post(`/gimnasio/reservaciones/${reservacionId}/quitar`, {})).status).toBe(201);
    expect((await compraDe(a)).clasesUsadas).toBe(0);
    expect((await s.h.prisma.clase.findUniqueOrThrow({ where: { id: c.id } })).ocupados).toBe(1);
    // A quien reservó no se le quita desde la lista.
    const e = await socioConPaquete(g, 'Eva', '5555555555');
    const f = await clase(g, HOY, '20:00');
    en(HOY, '17:00');
    const re = await reservar(g, e, f.id);
    en(HOY, '19:30');
    expect((await g.api('OPERADOR').post(`/gimnasio/reservaciones/${re}/quitar`, {})).body.code).toBe('NO_AGREGADA_EN_RECEPCION');
    // Lista cerrada: no se agrega ni se quita; hay que reabrir.
    en(HOY, '20:10');
    await cerrar(g, f.id);
    expect((await agregar(g, f.id, a)).body.code).toBe('LISTA_CERRADA');
  });

  it('permisos: el Operador solo toma lista de hoy y de ayer (403 antes); Gerente y Dueño cualquier día; Operador reabre hoy y ayer', async () => {
    const g = await gimnasio();
    const a = await socioConPaquete(g, 'Ana', '5511111111');
    const hoyC = await clase(g, '2026-09-29', '20:00');
    const viejo = await clase(g, '2026-09-26', '18:00');
    const compra = await compraDe(a);
    await s.h.prisma.reservacion.create({
      data: { tenantId: g.tenant.id, claseId: hoyC.id, socioId: a, compraId: compra.id, llave: llave(), creadaPorId: compra.id },
    });
    en(HOY, '01:00');
    expect((await g.api('OPERADOR').get(`/gimnasio/hoy?dia=2026-09-29`)).status).toBe(200);
    expect((await g.api('OPERADOR').get(`/gimnasio/hoy?dia=2026-09-28`)).status).toBe(403);
    expect((await g.api('GERENTE').get(`/gimnasio/hoy?dia=2026-09-26`)).status).toBe(200);
    expect((await g.api('OPERADOR').get(`/gimnasio/clases/${viejo.id}/lista`)).status).toBe(403);
    expect((await g.api('GERENTE').get(`/gimnasio/clases/${viejo.id}/lista`)).status).toBe(200);
    expect((await g.api('OPERADOR').get(`/gimnasio/clases/${hoyC.id}/lista`)).status).toBe(200);
    expect((await reabrir(g, viejo.id, 'OPERADOR')).status).toBe(403);
    // Ayer, ya pasada su hora y aún sin cierre guardado: la lista sigue abierta hasta las 3 am de hoy.
    expect((await lista(g, hoyC.id, 'OPERADOR')).estado).toBe('ABIERTA');
  });
});
