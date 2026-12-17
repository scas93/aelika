import { tokenFor } from './auth';
import { auth, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';

// Gimnasio, etapa 2 (Recepción, docs/gimnasio.md): socios, registrar compra, cola, límite, deshacer y anular.
// El reloj está fijo en el miércoles 2026-09-30, 10:00 de Ciudad de México; `jest.setSystemTime` lo mueve.
describe('Gimnasio · recepción', () => {
  const s = usarSuite();
  const CODIGO = 'TIPO_NEGOCIO_NO_SOPORTADO';
  const ROLES = ['DUENO', 'GERENTE', 'OPERADOR'] as const;
  const HOY = '2026-09-30';
  const ya = (iso: string) => jest.setSystemTime(new Date(iso));
  let llaveN = 0;
  const llave = () => `llave-${(llaveN += 1)}-${Math.random().toString(36).slice(2)}`;

  async function gimnasio(slug = 'gimnasio-prueba') {
    const tenant = await s.h.prisma.tenant.create({
      data: {
        slug,
        nombre: 'Gimnasio',
        tipoStorefront: 'GIMNASIO',
        botApiKey: `llave-${slug}`,
      },
    });
    const usuarios = {} as Record<(typeof ROLES)[number], { id: string; email: string }>;
    for (const rol of ROLES) {
      usuarios[rol] = await s.h.prisma.user.create({
        data: {
          tenantId: tenant.id,
          nombre: `Usuario ${rol}`,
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
  type Gym = Awaited<ReturnType<typeof gimnasio>>;

  async function paquete(g: Gym, extra: Record<string, unknown> = {}) {
    const res = await g.api().post('/gimnasio/paquetes', {
      nombre: 'Paquete 8 clases',
      clases: 8,
      precio: 890,
      aceptaTarjeta: true,
      aceptaEfectivo: true,
      limitePorPersona: null,
      visible: true,
      masElegido: false,
      ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  const registrar = (
    g: Gym,
    paqueteId: string,
    cuerpo: Record<string, unknown>,
    rol: (typeof ROLES)[number] = 'OPERADOR',
  ) => g.api(rol).post('/gimnasio/compras', { paqueteId, llave: llave(), ...cuerpo });

  async function socio(g: Gym, nombre = 'Ana Pérez', telefono = '5512345678') {
    const res = await g.api('OPERADOR').post('/gimnasio/socios', { nombre, telefono });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  const detalle = async (g: Gym, id: string) => {
    const res = await g.api('OPERADOR').get(`/gimnasio/socios/${id}`);
    expect(res.status).toBe(200);
    return res.body;
  };

  it('cada rol hace solo lo suyo y la API lo rechaza (no solo la pantalla)', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    for (const rol of ROLES)
      for (const url of ['/gimnasio/socios', '/gimnasio/paquetes-vendibles'])
        expect([rol, url, (await g.api(rol).get(url)).status]).toEqual([rol, url, 200]);

    // Operador: agrega socios y registra compras.
    const compra = await registrar(g, p, { socioId: id }, 'OPERADOR');
    expect(compra.status).toBe(201);
    const compraId = compra.body.compra.id as string;

    // Operador no edita socios, no deshace, no anula ni administra paquetes.
    const op = g.api('OPERADOR');
    expect(
      (await op.patch(`/gimnasio/socios/${id}`).send({ nombre: 'X', telefono: '5598765432' })).status,
    ).toBe(403);
    expect((await op.post(`/gimnasio/compras/${compraId}/deshacer`, { motivo: 'x' })).status).toBe(403);
    expect((await op.post(`/gimnasio/compras/${compraId}/anular`, { motivo: 'x' })).status).toBe(403);
    expect((await op.get('/gimnasio/paquetes')).status).toBe(403);
    expect((await detalle(g, id)).compras[0].estado).toBe('CONFIRMADA');

    // Gerente y Dueño sí.
    for (const rol of ['GERENTE', 'DUENO'] as const) {
      expect(
        (await g.api(rol).patch(`/gimnasio/socios/${id}`).send({ nombre: 'Ana Pérez', telefono: '5512345678' })).status,
      ).toBe(200);
    }
  });

  it('menudeo, mayoreo y hotel no pueden usar nada de la recepción', async () => {
    for (const tipo of ['RETAIL_B2C', 'RETAIL_B2B', 'HOTEL'] as const) {
      await s.h.prisma.tenant.update({ where: { id: s.base.tenant.id }, data: { tipoStorefront: tipo } });
      const api = apiRol(s.h, s.base, 'DUENO');
      for (const url of ['/gimnasio/socios', '/gimnasio/paquetes-vendibles']) {
        const res = await api.get(url);
        expect([tipo, url, res.status, res.body.code]).toEqual([tipo, url, 403, CODIGO]);
      }
      expect((await api.post('/gimnasio/socios', { nombre: 'A', telefono: '5512345678' })).status).toBe(403);
      expect((await api.post('/gimnasio/compras', {})).status).toBe(403);
    }
    expect(await s.h.prisma.socioGimnasio.count()).toBe(0);
    expect(await s.h.prisma.compraPaquete.count()).toBe(0);
  });

  it('teléfono: acepta +52, 52, espacios, guiones y paréntesis; rechaza lo demás con un mensaje claro', async () => {
    const g = await gimnasio();
    const op = g.api('OPERADOR');
    let n = 0;
    for (const bueno of ['55 1234 5678', '+52 55 2234 5678', '52 55 3234 5678', '(55) 4234-5678', '5552345678']) {
      const res = await op.post('/gimnasio/socios', { nombre: `Socio ${(n += 1)}`, telefono: bueno });
      expect([bueno, res.status]).toEqual([bueno, 201]);
      expect(res.body.telefono).toMatch(/^\d{10}$/);
    }
    for (const malo of ['551234567', '55123456789', '9915512345678', '+52 1 55 1234 5678', '55 1234 56ab', '']) {
      const res = await op.post('/gimnasio/socios', { nombre: 'Malo', telefono: malo });
      expect([malo, res.status]).toEqual([malo, 400]);
      expect(String(res.body.message)).toMatch(/teléfono/i);
    }
    expect(await s.h.prisma.socioGimnasio.count()).toBe(5);
  });

  it('teléfono: un duplicado se rechaza (aunque venga con otro formato) y en otro gimnasio no choca', async () => {
    const g = await gimnasio();
    const otro = await gimnasio('otro-gimnasio');
    const id = await socio(g, 'Ana', '5512345678');
    const dup = await g.api('OPERADOR').post('/gimnasio/socios', { nombre: 'Otra Ana', telefono: '+52 55 1234 5678' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('TELEFONO_DUPLICADO');
    expect(dup.body.socioId).toBe(id);
    expect((await otro.api('OPERADOR').post('/gimnasio/socios', { nombre: 'Ana', telefono: '5512345678' })).status).toBe(201);
    // Aislamiento: el socio de un gimnasio no existe en el otro.
    expect((await otro.api('OPERADOR').get(`/gimnasio/socios/${id}`)).status).toBe(404);
  });

  it('Gerente y Dueño corrigen nombre y teléfono con el mismo validador, sin duplicar, y queda quién y qué había antes', async () => {
    const g = await gimnasio();
    const a = await socio(g, 'Ana', '5512345678');
    await socio(g, 'Beto', '5598765432');
    const cambiar = (cuerpo: object, rol: (typeof ROLES)[number] = 'GERENTE') =>
      g.api(rol).patch(`/gimnasio/socios/${a}`).send(cuerpo);
    expect((await cambiar({ nombre: 'Ana', telefono: '5598765432' })).status).toBe(409);
    expect((await cambiar({ nombre: 'Ana', telefono: '1234' })).status).toBe(400);
    expect((await cambiar({ nombre: 'Ana María', telefono: '+52 55 1111 2222' })).status).toBe(200);
    const fila = await s.h.prisma.socioGimnasio.findUniqueOrThrow({ where: { id: a } });
    expect([fila.nombre, fila.telefono]).toEqual(['Ana María', '5511112222']);
    const bitacora = await s.h.prisma.socioCorreccion.findMany({ where: { socioId: a } });
    expect(bitacora).toHaveLength(1);
    expect(bitacora[0]).toMatchObject({
      nombreAnterior: 'Ana',
      telefonoAnterior: '5512345678',
      porId: g.usuarios.GERENTE.id,
    });
  });

  it('lista: búsqueda por nombre o teléfono, paginación y un solo estado por socio', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    for (let i = 1; i <= 25; i++)
      await s.h.prisma.socioGimnasio.create({
        data: {
          tenantId: g.tenant.id,
          nombre: `Socio ${String(i).padStart(2, '0')}`,
          telefono: `55000000${String(i).padStart(2, '0')}`,
          creadoPorId: g.usuarios.OPERADOR.id,
        },
      });
    const conPaquete = await socio(g, 'Zoe Con Paquete', '5599999999');
    await registrar(g, p, { socioId: conPaquete });
    const op = g.api('OPERADOR');
    const pag1 = await op.get('/gimnasio/socios');
    expect(pag1.body).toMatchObject({ total: 26, pagina: 1, porPagina: 20, paginas: 2 });
    expect(pag1.body.socios).toHaveLength(20);
    expect((await op.get('/gimnasio/socios?pagina=2')).body.socios).toHaveLength(6);
    expect((await op.get('/gimnasio/socios?q=socio 07')).body.socios.map((x: { nombre: string }) => x.nombre)).toEqual(['Socio 07']);
    expect((await op.get('/gimnasio/socios?q=55 0000 0013')).body.socios.map((x: { nombre: string }) => x.nombre)).toEqual(['Socio 13']);
    const zoe = (await op.get('/gimnasio/socios?q=zoe')).body.socios[0];
    expect(zoe.estado).toBe('ACTIVO');
    expect(zoe.paquete).toMatchObject({ clasesRestantes: 8, venceEl: '2026-10-29' });
    expect(pag1.body.socios[0].estado).toBe('SIN_PAQUETE');
  });

  it('sin paquete: se activa al confirmar, el día de hoy es el día 1 y se copian las condiciones', async () => {
    const g = await gimnasio();
    const p = await paquete(g, { precio: 890 });
    const res = await registrar(g, p, { socio: { nombre: 'Valeria Cruz', telefono: '+52 55 4321 8765' } });
    expect(res.status).toBe(201);
    expect(res.body.enCola).toBe(false);
    expect(res.body.compra).toMatchObject({
      paquete: 'Paquete 8 clases',
      precio: '890.00',
      clasesTotales: 8,
      estado: 'CONFIRMADA',
      inicioDia: HOY,
      finDia: '2026-10-29',
    });
    const id = res.body.socio.id as string;
    // Los cambios del paquete no alteran la compra ya hecha.
    expect(
      (
        await g.api().patch(`/gimnasio/paquetes/${p}`).send({
          nombre: 'Otro nombre', clases: 20, precio: 100, aceptaTarjeta: true, aceptaEfectivo: true,
          limitePorPersona: null, visible: true, masElegido: false,
        })
      ).status,
    ).toBe(200);
    const d = await detalle(g, id);
    expect(d.estado).toBe('ACTIVO');
    expect(d.activa).toMatchObject({ paquete: 'Paquete 8 clases', precio: '890.00', clasesTotales: 8, confirmadaPor: 'Usuario OPERADOR' });
    expect(d.enCola).toBeNull();
  });

  it('solo se venden paquetes visibles con efectivo; la prueba y los ocultos se rechazan en el servidor', async () => {
    const g = await gimnasio();
    const normal = await paquete(g, { nombre: 'Normal' });
    const suelta = await paquete(g, { nombre: 'Clase suelta', clases: 1, precio: 150 });
    const prueba = await paquete(g, { nombre: 'Prueba', clases: 1, precio: 50, aceptaEfectivo: false, limitePorPersona: 1, esPrueba: true });
    const soloTarjeta = await paquete(g, { nombre: 'Solo tarjeta', aceptaEfectivo: false });
    const oculto = await paquete(g, { nombre: 'Oculto', visible: false });
    const vendibles = (await g.api('OPERADOR').get('/gimnasio/paquetes-vendibles')).body;
    expect(vendibles.map((x: { nombre: string }) => x.nombre).sort()).toEqual(['Clase suelta', 'Normal']);
    expect(Object.keys(vendibles[0]).sort()).toEqual(['clases', 'id', 'nombre', 'precio', 'vigenciaDias']);
    const id = await socio(g);
    expect((await registrar(g, suelta, { socioId: id })).status).toBe(201);
    for (const [paqueteId, estado] of [[prueba, 409], [soloTarjeta, 409], [oculto, 404], ['no-existe', 404]] as const)
      expect([paqueteId, (await registrar(g, paqueteId, { socioId: id })).status]).toEqual([paqueteId, estado]);
    expect(await s.h.prisma.compraPaquete.count()).toBe(1);
    void normal;
  });

  it('con un activo vigente la compra queda en cola sin fecha fija; con activo y cola no se vende otro', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    expect((await registrar(g, p, { socioId: id })).body.enCola).toBe(false);
    const segunda = await registrar(g, p, { socioId: id });
    expect(segunda.status).toBe(201);
    expect(segunda.body.enCola).toBe(true);
    expect(segunda.body.compra).toMatchObject({ estado: 'EN_COLA', inicioDia: null, empiezaComoMaximoEl: '2026-10-30' });
    const tercera = await registrar(g, p, { socioId: id });
    expect(tercera.status).toBe(409);
    expect(tercera.body.message).toMatch(/activo y otro en cola/);
    expect(await s.h.prisma.compraPaquete.count()).toBe(2);
    const d = await detalle(g, id);
    expect(d.enCola.paquete).toBe('Paquete 8 clases');
    expect(d.compras).toHaveLength(2);
  });

  it('doble toque: el mismo intento reenviado no crea otra compra; una segunda compra intencional sí entra a la cola', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    const cuerpo = { paqueteId: p, llave: 'mismo-intento-12345', socioId: id };
    const [a, b] = await Promise.all([
      g.api('OPERADOR').post('/gimnasio/compras', cuerpo),
      g.api('OPERADOR').post('/gimnasio/compras', cuerpo),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.compra.id).toBe(b.body.compra.id);
    expect(await s.h.prisma.compraPaquete.count()).toBe(1);
    const otraVez = await g.api('OPERADOR').post('/gimnasio/compras', cuerpo);
    expect(otraVez.body.reutilizada).toBe(true);
    expect(await s.h.prisma.compraPaquete.count()).toBe(1);
    // Una llave nueva es otra compra: entra a la cola.
    expect((await registrar(g, p, { socioId: id })).body.enCola).toBe(true);
    // La misma llave para otro paquete no se confunde con la compra anterior.
    const p2 = await paquete(g, { nombre: 'Otro' });
    expect((await g.api('OPERADOR').post('/gimnasio/compras', { ...cuerpo, paqueteId: p2 })).status).toBe(409);
  });

  it('doble toque con un socio nuevo: una sola compra y un solo socio', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cuerpo = { paqueteId: p, llave: 'socio-nuevo-12345', socio: { nombre: 'Nuevo', telefono: '5577778888' } };
    const res = await Promise.all([1, 2, 3].map(() => g.api('OPERADOR').post('/gimnasio/compras', cuerpo)));
    expect(res.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(await s.h.prisma.socioGimnasio.count()).toBe(1);
    expect(await s.h.prisma.compraPaquete.count()).toBe(1);
  });

  it('dos operadores a la vez con el mismo socio: un activo y una en cola, nunca dos activos ni tres compras', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    const res = await Promise.all([1, 2, 3].map(() => registrar(g, p, { socioId: id })));
    expect(res.map((r) => r.status).sort()).toEqual([201, 201, 409]);
    const compras = await s.h.prisma.compraPaquete.findMany({ where: { socioId: id } });
    expect(compras).toHaveLength(2);
    expect(compras.filter((c) => c.inicioDia !== null)).toHaveLength(1);
  });

  it('la cola entra sola cuando vence el activo, sin proceso programado, y una compra nueva ya cuenta con ella', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    await registrar(g, p, { socioId: id });
    const cola = (await registrar(g, p, { socioId: id })).body.compra.id as string;
    // 29 de octubre 23:59: el activo sigue vigente.
    ya('2026-10-30T05:59:00.000Z');
    expect((await detalle(g, id)).enCola?.id).toBe(cola);
    // 30 de octubre 00:00 (CDMX): venció; la cola ya es la activa, día 1 = 30 de octubre.
    ya('2026-10-30T06:00:00.000Z');
    const d = await detalle(g, id);
    expect(d.enCola).toBeNull();
    expect(d.activa).toMatchObject({ id: cola, estado: 'CONFIRMADA', inicioDia: '2026-10-30', finDia: '2026-11-28' });
    expect(d.estado).toBe('ACTIVO');
    // Leer no escribió nada: la compra sigue «sin empezar» en la base hasta que alguien escribe.
    expect((await s.h.prisma.compraPaquete.findUniqueOrThrow({ where: { id: cola } })).inicioDia).toBeNull();
    // Escribir la deja guardada, y como ya hay activo, la nueva queda en cola.
    expect((await registrar(g, p, { socioId: id })).body.enCola).toBe(true);
    expect((await s.h.prisma.compraPaquete.findUniqueOrThrow({ where: { id: cola } })).inicioDia).not.toBeNull();
  });

  it('con el activo vencido o con 0 clases, la compra nueva se activa de inmediato', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    const primera = (await registrar(g, p, { socioId: id })).body.compra.id as string;
    // Con 0 clases (se simula el uso: aún no hay reservaciones): se activa hoy, no queda en cola.
    await s.h.prisma.compraPaquete.update({ where: { id: primera }, data: { clasesUsadas: 8 } });
    expect((await detalle(g, id)).estado).toBe('SIN_CLASES');
    const sinClases = await registrar(g, p, { socioId: id });
    expect(sinClases.body.enCola).toBe(false);
    expect(sinClases.body.compra.inicioDia).toBe(HOY);
    // Con el activo vencido: se activa el día de hoy (día 1).
    ya('2026-12-15T18:00:00.000Z');
    expect((await detalle(g, id)).estado).toBe('VENCIDO');
    const vencido = await registrar(g, p, { socioId: id });
    expect(vencido.body.enCola).toBe(false);
    expect(vencido.body.compra.inicioDia).toBe('2026-12-15');
  });

  it('límite por persona: cuentan las confirmadas y las anuladas; una deshecha no', async () => {
    const g = await gimnasio();
    const p = await paquete(g, { limitePorPersona: 1 });
    const id = await socio(g);
    const primera = await registrar(g, p, { socioId: id });
    expect(primera.status).toBe(201);
    const choca = await registrar(g, p, { socioId: id });
    expect(choca.status).toBe(409);
    expect(choca.body.message).toMatch(/límite de 1 compra por persona/);
    // Deshecha: ya no cuenta, se puede comprar otra vez.
    const compraId = primera.body.compra.id as string;
    expect((await g.api('GERENTE').post(`/gimnasio/compras/${compraId}/deshacer`, { motivo: 'Se equivocó de paquete' })).status).toBe(201);
    const segunda = await registrar(g, p, { socioId: id });
    expect(segunda.status).toBe(201);
    // Anulada por reembolso: sigue contando.
    expect((await g.api('DUENO').post(`/gimnasio/compras/${segunda.body.compra.id}/anular`, { motivo: 'Reembolso en efectivo' })).status).toBe(201);
    expect((await registrar(g, p, { socioId: id })).status).toBe(409);
    // El límite es por paquete: otro paquete sigue disponible.
    const otro = await paquete(g, { nombre: 'Otro', limitePorPersona: 1 });
    expect((await registrar(g, otro, { socioId: id })).status).toBe(201);
    // Y se aplica el valor del paquete en ese momento: subirlo permite otra compra.
    expect(
      (
        await g.api().patch(`/gimnasio/paquetes/${p}`).send({
          nombre: 'Paquete 8 clases', clases: 8, precio: 890, aceptaTarjeta: true, aceptaEfectivo: true,
          limitePorPersona: 5, visible: true, masElegido: false,
        })
      ).status,
    ).toBe(200);
    expect((await registrar(g, p, { socioId: id })).status).toBe(201);
  });

  it('deshacer y anular piden motivo, no se repiten y deshacer exige que no se haya usado', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const id = await socio(g);
    const compra = (await registrar(g, p, { socioId: id })).body.compra.id as string;
    const gerente = g.api('GERENTE');
    expect((await gerente.post(`/gimnasio/compras/${compra}/deshacer`, {})).status).toBe(400);
    expect((await gerente.post(`/gimnasio/compras/${compra}/deshacer`, { motivo: '   ' })).status).toBe(400);
    expect((await gerente.post(`/gimnasio/compras/${compra}/anular`, {})).status).toBe(400);
    // Con uso: no se deshace, sí se anula.
    await s.h.prisma.compraPaquete.update({ where: { id: compra }, data: { clasesUsadas: 2 } });
    const usado = await gerente.post(`/gimnasio/compras/${compra}/deshacer`, { motivo: 'Error' });
    expect(usado.status).toBe(409);
    expect(usado.body.message).toMatch(/Anular por reembolso/);
    expect((await gerente.post(`/gimnasio/compras/${compra}/anular`, { motivo: 'Reembolso' })).status).toBe(201);
    // Finales: una anulada no se deshace ni se anula otra vez.
    expect((await gerente.post(`/gimnasio/compras/${compra}/deshacer`, { motivo: 'x' })).status).toBe(409);
    expect((await gerente.post(`/gimnasio/compras/${compra}/anular`, { motivo: 'x' })).status).toBe(409);
    const fila = await s.h.prisma.compraPaquete.findUniqueOrThrow({ where: { id: compra } });
    expect(fila).toMatchObject({ estado: 'ANULADA', motivo: 'Reembolso', cerradaPorId: g.usuarios.GERENTE.id });
    expect(fila.cerradaAt).not.toBeNull();
    expect((await detalle(g, id)).estado).toBe('SIN_PAQUETE');
    expect((await gerente.post('/gimnasio/compras/no-existe/anular', { motivo: 'x' })).status).toBe(404);
  });

  it('al deshacer o anular el activo, la cola empieza en ese momento; anular la cola o un vencido solo la marca', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const gerente = g.api('GERENTE');
    // Deshacer el activo: la cola empieza hoy.
    const a = await socio(g, 'Ana', '5511110001');
    const activa = (await registrar(g, p, { socioId: a })).body.compra.id as string;
    const cola = (await registrar(g, p, { socioId: a })).body.compra.id as string;
    ya('2026-10-05T18:00:00.000Z');
    expect((await gerente.post(`/gimnasio/compras/${activa}/deshacer`, { motivo: 'Error' })).status).toBe(201);
    const da = await detalle(g, a);
    expect(da.activa).toMatchObject({ id: cola, inicioDia: '2026-10-05', finDia: '2026-11-03' });
    expect(da.enCola).toBeNull();
    // Anular la que está en cola: el activo no cambia.
    const b = await socio(g, 'Beto', '5511110002');
    const activaB = (await registrar(g, p, { socioId: b })).body.compra.id as string;
    const colaB = (await registrar(g, p, { socioId: b })).body.compra.id as string;
    expect((await gerente.post(`/gimnasio/compras/${colaB}/anular`, { motivo: 'Se arrepintió' })).status).toBe(201);
    const db = await detalle(g, b);
    expect(db.activa.id).toBe(activaB);
    expect(db.enCola).toBeNull();
    expect(db.compras.find((c: { id: string }) => c.id === colaB).estado).toBe('ANULADA');
    // Anular una vencida: solo la marca.
    const c = await socio(g, 'Cata', '5511110003');
    const vieja = (await registrar(g, p, { socioId: c })).body.compra.id as string;
    ya('2027-01-10T18:00:00.000Z');
    expect((await detalle(g, c)).estado).toBe('VENCIDO');
    // El token se crea de nuevo: con el reloj en 2027 el anterior ya caducó.
    expect((await g.api('GERENTE').post(`/gimnasio/compras/${vieja}/anular`, { motivo: 'Reembolso tardío' })).status).toBe(201);
    expect((await detalle(g, c)).estado).toBe('SIN_PAQUETE');
  });

  it('un gimnasio no ve ni toca las compras ni los socios de otro', async () => {
    const g = await gimnasio();
    const otro = await gimnasio('otro-gimnasio');
    const p = await paquete(g);
    const id = await socio(g);
    const compra = (await registrar(g, p, { socioId: id })).body.compra.id as string;
    expect((await registrar(otro, p, { socioId: id })).status).toBe(404);
    expect((await otro.api('GERENTE').post(`/gimnasio/compras/${compra}/anular`, { motivo: 'x' })).status).toBe(404);
    expect((await otro.api('GERENTE').patch(`/gimnasio/socios/${id}`).send({ nombre: 'X', telefono: '5500000000' })).status).toBe(404);
    expect((await otro.api('OPERADOR').get('/gimnasio/socios')).body.total).toBe(0);
  });

  it('no toca pedidos ni pagos: la compra vive en su propio registro', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const antes = [await s.h.prisma.order.count(), await s.h.prisma.payment.count()];
    await registrar(g, p, { socio: { nombre: 'Solo recepción', telefono: '5533334444' } });
    expect([await s.h.prisma.order.count(), await s.h.prisma.payment.count()]).toEqual(antes);
    expect(await s.h.prisma.cliente.count({ where: { tenantId: g.tenant.id } })).toBe(0);
  });
});
