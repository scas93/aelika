import { Logger } from '@nestjs/common';
import request from 'supertest';
import type { Server } from 'http';
import { tokenFor } from './auth';
import { conectarStripe } from './db';
import { auth, cederEventLoop, postWebhook, usarSuite } from './helpers';
import { PagosGimnasioService } from '../../src/gimnasio/pagos-gimnasio.service';

// Gimnasio, etapa 5a (docs/gimnasio.md, «Pago con tarjeta»): intento de pago, compra solo al confirmar Stripe, reembolso automático,
// clase de prueba, intentos caducados y Stripe en Ajustes. Stripe es el falso del harness; el webhook va firmado de verdad.
// El reloj está fijo en el miércoles 2026-09-30, 10:00 de Ciudad de México.
describe('Gimnasio · pago con tarjeta', () => {
  const s = usarSuite();
  const HOY = '2026-09-30';
  const TEL = '5512345678';
  let codigos: { telefono: string; codigo: string }[] = [];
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
        if (r) codigos.push({ telefono: r[1], codigo: r[2] });
      });
  });
  afterEach(() => {
    espia.mockRestore();
    process.env = { ...entorno };
  });

  const anon = () => request(s.h.app.getHttpServer() as Server);
  const avanzar = (segundos: number) =>
    jest.setSystemTime(new Date(Date.now() + segundos * 1000));

  async function gimnasio(opciones: { stripe?: boolean; slug?: string } = {}) {
    const slug = opciones.slug ?? 'gym-tarjeta';
    const tenant = await s.h.prisma.tenant.create({
      data: {
        slug,
        nombre: 'Gym Tarjeta',
        tipoStorefront: 'GIMNASIO',
        botApiKey: `llave-${slug}`,
        estadoTienda: 'PUBLICADA',
      },
    });
    if (opciones.stripe !== false) await conectarStripe(s.h.prisma, tenant.id);
    const usuario = (rol: 'DUENO' | 'GERENTE' | 'OPERADOR') =>
      s.h.prisma.user.create({
        data: {
          tenantId: tenant.id,
          nombre: `Persona ${rol}`,
          email: `${rol.toLowerCase()}@${slug}.test`,
          passwordHash: 'x',
          rol,
        },
      });
    const dueno = await usuario('DUENO');
    const gerente = await usuario('GERENTE');
    const operador = await usuario('OPERADOR');
    const api =
      (
        u: { id: string; email: string },
        rol: 'DUENO' | 'GERENTE' | 'OPERADOR',
      ) =>
      () =>
        auth(s.h, tokenFor(s.h.jwt, u, tenant.id, rol));
    return {
      tenant,
      panel: api(dueno, 'DUENO'),
      gerente: api(gerente, 'GERENTE'),
      operador: api(operador, 'OPERADOR'),
      base: `/public/gimnasio/${slug}`,
    };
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

  /** Entra con un número: la primera vez se registra; las siguientes entra directo (otra pestaña). */
  async function entrar(g: Gym, telefono = TEL, nombre = 'Ana Pérez') {
    expect((await post(g, '/acceso/pedir-codigo', { telefono })).status).toBe(
      200,
    );
    const v = await post(g, '/acceso/verificar', {
      telefono,
      codigo: codigos.at(-1)!.codigo,
    });
    if (v.body.paso === 'LISTO') return cookieDe(v);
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
  const prueba = (g: Gym) =>
    paquete(g, {
      nombre: 'Clase de prueba',
      clases: 1,
      precio: 50,
      aceptaTarjeta: true,
      aceptaEfectivo: false,
      limitePorPersona: 1,
      esPrueba: true,
    });

  let n = 0;
  const llave = () => `llave-tarjeta-${++n}`;
  const precioDe = (p: Paq) => Number(p.precio).toFixed(2);
  const iniciar = (
    g: Gym,
    cookie: string,
    p: Paq,
    extra: Record<string, unknown> = {},
  ) =>
    post(
      g,
      '/yo/pagos',
      { paqueteId: p.id, precio: precioDe(p), llave: llave(), ...extra },
      cookie,
    );
  const yo = async (g: Gym, cookie: string) =>
    (await get(g, '/yo', cookie)).body;
  const socioDe = (g: Gym, telefono = TEL) =>
    s.h.prisma.socioGimnasio.findFirstOrThrow({
      where: { tenantId: g.tenant.id, telefono },
    });
  const compras = (g: Gym) =>
    s.h.prisma.compraPaquete.findMany({
      where: { tenantId: g.tenant.id },
      orderBy: { confirmadaAt: 'asc' },
    });
  const intento = (id: string) =>
    s.h.prisma.intentoPagoPaquete.findUniqueOrThrow({ where: { id } });
  const vender = async (g: Gym, p: Paq, telefono = TEL) =>
    g.panel().post('/gimnasio/compras', {
      paqueteId: p.id,
      socioId: (await socioDe(g, telefono)).id,
      llave: llave(),
    });

  /** Evento firmado de Stripe para un cobro de gimnasio (los metadatos son los que pone el servidor al crear el cobro). */
  async function eventoDe(
    tipo:
      | 'payment_intent.succeeded'
      | 'payment_intent.payment_failed'
      | 'payment_intent.canceled',
    intentoId: string,
    extra: { metadata?: Record<string, string>; piId?: string } = {},
  ) {
    const i = await intento(intentoId);
    const piId = extra.piId ?? i.stripePaymentIntentId!;
    return {
      id: `evt_${tipo.replace(/\W/g, '_')}_${piId}_${Math.random().toString(36).slice(2, 8)}`,
      object: 'event',
      api_version: '2024-06-20',
      created: 1790000000,
      type: tipo,
      livemode: false,
      pending_webhooks: 1,
      request: { id: null, idempotency_key: null },
      data: {
        object: {
          id: piId,
          object: 'payment_intent',
          amount: Math.round(Number(i.precio) * 100),
          currency: 'mxn',
          created: 1790000000,
          payment_method_types: ['card'],
          status:
            tipo === 'payment_intent.succeeded'
              ? 'succeeded'
              : 'requires_payment_method',
          metadata: {
            aelikaTipo: 'GIMNASIO_PAQUETE',
            intentoId: i.id,
            tenantId: i.tenantId,
            slug: 'gym-tarjeta',
            ...extra.metadata,
          },
        },
      },
    };
  }
  /** El socio paga: Stripe marca el cobro como pagado y manda el webhook. */
  async function pagar(intentoId: string) {
    const i = await intento(intentoId);
    s.h.fakes.piStore.get(i.stripePaymentIntentId!).status = 'succeeded';
    return postWebhook(
      s.h,
      await eventoDe('payment_intent.succeeded', intentoId),
    );
  }
  /** Crea el intento y devuelve su id. */
  async function abrir(g: Gym, cookie: string, p: Paq) {
    const r = await iniciar(g, cookie, p);
    expect(r.status).toBe(200);
    return r.body.id as string;
  }

  it('sin Stripe conectado: el socio solo ve los paquetes de efectivo, se le explica y pagar con tarjeta da 409', async () => {
    const g = await gimnasio({ stripe: false });
    const mixto = await paquete(g, { nombre: 'Mixto' });
    await paquete(g, { nombre: 'Solo tarjeta', aceptaEfectivo: false });
    await prueba(g);
    const cookie = await entrar(g);

    const visitante = (await get(g, '/paquetes')).body;
    expect(visitante.map((p: { id: string }) => p.id)).toEqual([mixto.id]);
    expect(visitante[0]).toMatchObject({ efectivo: true, tarjeta: false });
    const socio = (await get(g, '/yo/paquetes', cookie)).body;
    expect(socio.map((p: { id: string }) => p.id)).toEqual([mixto.id]);
    const info = (await get(g, '')).body;
    expect(info).toMatchObject({
      tarjetaDisponible: false,
      hayPaquetesSoloTarjeta: true,
    });
    expect((await yo(g, cookie)).tarjetaDisponible).toBe(false);

    const r = await iniciar(g, cookie, mixto);
    expect([r.status, r.body.code]).toEqual([409, 'TARJETA_NO_DISPONIBLE']);
    expect(await s.h.prisma.intentoPagoPaquete.count()).toBe(0);
    expect(s.h.fakes.paymentIntentsCreate).not.toHaveBeenCalled();
  });

  it('Stripe con la cuenta sin habilitar cobros cuenta como no conectado', async () => {
    const g = await gimnasio({ stripe: false });
    await conectarStripe(s.h.prisma, g.tenant.id, false);
    const p = await paquete(g);
    const cookie = await entrar(g);
    const r = await iniciar(g, cookie, p);
    expect([r.status, r.body.code]).toEqual([409, 'TARJETA_NO_DISPONIBLE']);
    expect((await get(g, '')).body.tarjetaDisponible).toBe(false);
  });

  it('con Stripe: el visitante ve los de tarjeta (no la prueba); el socio que califica ve también la prueba', async () => {
    const g = await gimnasio();
    const mixto = await paquete(g, { nombre: 'Mixto' });
    const soloTarjeta = await paquete(g, {
      nombre: 'Solo tarjeta',
      aceptaEfectivo: false,
    });
    const solaPrueba = await prueba(g);
    const efectivo = await paquete(g, {
      nombre: 'Efectivo',
      aceptaTarjeta: false,
    });

    const visitante = (await get(g, '/paquetes')).body;
    expect(visitante.map((p: { id: string }) => p.id)).toEqual([
      mixto.id,
      soloTarjeta.id,
      efectivo.id,
    ]);
    expect(
      visitante.find((p: { id: string }) => p.id === efectivo.id),
    ).toMatchObject({ efectivo: true, tarjeta: false });
    expect(
      visitante.find((p: { id: string }) => p.id === soloTarjeta.id),
    ).toMatchObject({ efectivo: false, tarjeta: true });
    expect((await get(g, '')).body).toMatchObject({
      tarjetaDisponible: true,
      hayPaquetesSoloTarjeta: false,
    });

    const cookie = await entrar(g);
    const socio = (await get(g, '/yo/paquetes', cookie)).body;
    expect(socio.map((p: { id: string }) => p.id)).toContain(solaPrueba.id);
    expect(
      socio.find((p: { id: string }) => p.id === solaPrueba.id),
    ).toMatchObject({
      esPrueba: true,
      efectivo: false,
      tarjeta: true,
    });
  });

  it('crea el intento: cobra lo que vio, a la cuenta del gimnasio y sin comisión; el doble clic no crea otro', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await entrar(g);
    const cuerpo = {
      paqueteId: p.id,
      precio: '890.00',
      llave: 'doble-clic-tarjeta-1',
    };
    const [a, b] = await Promise.all([
      post(g, '/yo/pagos', cuerpo, cookie),
      post(g, '/yo/pagos', cuerpo, cookie),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.id).toBe(b.body.id);
    expect(a.body.clientSecret).toBeTruthy();
    expect(a.body).toMatchObject({
      estado: 'PENDIENTE',
      total: '890.00',
      esPrueba: false,
    });
    expect(await s.h.prisma.intentoPagoPaquete.count()).toBe(1);
    expect(s.h.fakes.piStore.size).toBe(1);

    const [params, opciones] = s.h.fakes.paymentIntentsCreate.mock.calls[0];
    expect(params).toMatchObject({
      amount: 89000,
      currency: 'mxn',
      payment_method_types: ['card'],
      transfer_data: { destination: `acct_char_${g.tenant.id.slice(0, 8)}` },
      metadata: {
        aelikaTipo: 'GIMNASIO_PAQUETE',
        intentoId: a.body.id,
        tenantId: g.tenant.id,
      },
    });
    expect(params).not.toHaveProperty('application_fee_amount');
    expect(opciones.idempotencyKey).toBe(`gim-pi-${a.body.id}`);
    // Todavía no hay compra: el intento no es una compra.
    expect(await compras(g)).toHaveLength(0);
    expect((await yo(g, cookie)).estadoPaquete).toBe('SIN_PAQUETE');
    expect(await s.h.prisma.order.count()).toBe(0);
    expect(await s.h.prisma.payment.count()).toBe(0);
  });

  it('rechaza lo que no se puede cobrar: precio distinto, paquete oculto, de solo efectivo o ajeno', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const efectivo = await paquete(g, {
      nombre: 'Efectivo',
      aceptaTarjeta: false,
    });
    const oculto = await paquete(g, { nombre: 'Oculto', visible: false });
    const cookie = await entrar(g);

    const precio = await iniciar(g, cookie, p, { precio: '1.00' });
    expect([precio.status, precio.body.code]).toEqual([409, 'PRECIO_CAMBIO']);
    expect((await iniciar(g, cookie, efectivo)).status).toBe(404);
    expect((await iniciar(g, cookie, oculto)).status).toBe(404);
    expect(
      (
        await iniciar(g, cookie, {
          id: '00000000-0000-4000-8000-000000000000',
          precio: '890',
        })
      ).status,
    ).toBe(404);
    expect(await s.h.prisma.intentoPagoPaquete.count()).toBe(0);
    expect(s.h.fakes.paymentIntentsCreate).not.toHaveBeenCalled();
    // Sin sesión no hay pago.
    expect(
      (
        await post(g, '/yo/pagos', {
          paqueteId: p.id,
          precio: '890.00',
          llave: llave(),
        })
      ).status,
    ).toBe(401);
  });

  it('el pago confirmado crea la compra EN LÍNEA y activa el paquete; un webhook repetido (o dos a la vez) no duplica', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, p);

    const [uno, dos] = await Promise.all([pagar(id), pagar(id)]);
    expect([uno.status, dos.status]).toEqual([200, 200]);
    expect((await pagar(id)).status).toBe(200);

    const filas = await compras(g);
    expect(filas).toHaveLength(1);
    const socio = await socioDe(g);
    expect(filas[0]).toMatchObject({
      origen: 'EN_LINEA',
      esPrueba: false,
      estado: 'CONFIRMADA',
      confirmadaPorId: socio.id,
      nombrePaquete: 'Paquete 8',
      clasesTotales: 8,
      llave: `pago:${id}`,
    });
    expect(filas[0].precio.toFixed(2)).toBe('890.00');
    expect(filas[0].inicioDia?.toISOString().slice(0, 10)).toBe(HOY);
    expect(await intento(id)).toMatchObject({
      estado: 'PAGADO',
      compraId: filas[0].id,
      pendienteDe: null,
    });
    expect(s.h.fakes.refundsCreate).not.toHaveBeenCalled();

    const estado = (await get(g, `/yo/pagos/${id}`, cookie)).body;
    expect(estado).toMatchObject({
      estado: 'PAGADO',
      compra: { enCola: false, empiezaEl: HOY, clases: 8 },
    });
    expect((await yo(g, cookie)).estadoPaquete).toBe('ACTIVO');
    // Sin Order, Payment ni Cliente: el pedido de comercio no se toca.
    await cederEventLoop();
    expect(await s.h.prisma.order.count()).toBe(0);
    expect(await s.h.prisma.payment.count()).toBe(0);
    expect(await s.h.prisma.cliente.count()).toBe(0);
    expect(s.h.fakes.queueAdd).not.toHaveBeenCalled();
  });

  it('con un paquete activo la compra con tarjeta queda en cola, con la fecha en que empieza', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12', precio: 1190 });
    const cookie = await entrar(g);
    expect((await vender(g, p)).status).toBe(201);

    const vista = (await get(g, `/yo/paquetes/${otro.id}/compra`, cookie)).body;
    expect(vista).toMatchObject({ enCola: true, empiezaEl: '2026-10-30' });
    expect(vista.metodos).toEqual({ tarjeta: true, efectivo: true });

    const id = await abrir(g, cookie, otro);
    expect((await pagar(id)).status).toBe(200);
    const filas = await compras(g);
    expect(filas).toHaveLength(2);
    expect(filas[1]).toMatchObject({ origen: 'EN_LINEA', inicioDia: null });
    expect((await get(g, `/yo/pagos/${id}`, cookie)).body.compra).toMatchObject(
      {
        enCola: true,
        empiezaEl: '2026-10-30',
      },
    );
  });

  it('cola llena entre pagar y confirmar: se reembolsa solo, queda registrado y se avisa a Gerente y Dueño', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12', precio: 1190 });
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, p);
    // Mientras el socio paga, recepción le vende un activo y uno en cola.
    expect((await vender(g, otro)).status).toBe(201);
    expect((await vender(g, otro)).status).toBe(201);

    expect((await pagar(id)).status).toBe(200);
    expect(await compras(g)).toHaveLength(2);
    expect(await intento(id)).toMatchObject({
      estado: 'REEMBOLSADO',
      compraId: null,
      motivoReembolso: 'COLA_LLENA',
      stripeRefundId: 're_char_1',
    });
    expect(s.h.fakes.refundsCreate).toHaveBeenCalledTimes(1);
    const [parametros, opciones] = s.h.fakes.refundsCreate.mock.calls[0];
    expect(parametros).toMatchObject({
      payment_intent: (await intento(id)).stripePaymentIntentId,
      reverse_transfer: true,
    });
    expect(opciones.idempotencyKey).toBe(`gim-reembolso-${id}`);

    // El socio ve que se le reembolsó.
    const estado = (await get(g, `/yo/pagos/${id}`, cookie)).body;
    expect(estado.estado).toBe('REEMBOLSADO');
    expect(estado.mensaje).toMatch(/paquete activo y otro en cola/);
    expect((await yo(g, cookie)).pagoReembolsado).toMatchObject({
      paquete: 'Paquete 8',
      total: '890.00',
    });

    // Gerente y Dueño lo ven en el panel y reciben un correo; el Operador no.
    for (const api of [g.panel, g.gerente]) {
      const lista = await api().get('/gimnasio/reembolsos-automaticos');
      expect(lista.status).toBe(200);
      expect(lista.body).toEqual([
        expect.objectContaining({
          socio: 'Ana Pérez',
          paquete: 'Paquete 8',
          precio: '890.00',
          motivo: 'COLA_LLENA',
          reembolsado: true,
        }),
      ]);
    }
    expect(
      (await g.operador().get('/gimnasio/reembolsos-automaticos')).status,
    ).toBe(403);
    const destinatarios = s.h.fakes.correoEnviar.mock.calls
      .map(([para]) => para)
      .sort();
    expect(destinatarios).toEqual([
      'dueno@gym-tarjeta.test',
      'gerente@gym-tarjeta.test',
    ]);

    // Un webhook repetido no reembolsa dos veces ni activa nada.
    expect((await pagar(id)).status).toBe(200);
    expect(s.h.fakes.refundsCreate).toHaveBeenCalledTimes(1);
    expect(await compras(g)).toHaveLength(2);
  });

  it('límite por persona alcanzado entre pagar y confirmar: se reembolsa solo', async () => {
    const g = await gimnasio();
    const limitado = await paquete(g, {
      nombre: 'Una vez',
      limitePorPersona: 1,
    });
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, limitado);
    expect((await vender(g, limitado)).status).toBe(201);

    expect((await pagar(id)).status).toBe(200);
    expect(await intento(id)).toMatchObject({
      estado: 'REEMBOLSADO',
      motivoReembolso: 'LIMITE_POR_PERSONA',
    });
    expect(await compras(g)).toHaveLength(1);
    expect(s.h.fakes.refundsCreate).toHaveBeenCalledTimes(1);
  });

  it('si Stripe falla al reembolsar, el intento queda «reembolso pendiente» y el reintento del webhook lo completa', async () => {
    const g = await gimnasio();
    const limitado = await paquete(g, {
      nombre: 'Una vez',
      limitePorPersona: 1,
    });
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, limitado);
    expect((await vender(g, limitado)).status).toBe(201);
    s.h.fakes.refundsCreate.mockRejectedValueOnce(new Error('Stripe caído'));

    const primero = await pagar(id);
    expect(primero.status).toBe(500);
    expect(await intento(id)).toMatchObject({
      estado: 'REEMBOLSO_PENDIENTE',
      stripeRefundId: null,
    });
    expect((await get(g, `/yo/pagos/${id}`, cookie)).body.estado).toBe(
      'REEMBOLSANDO',
    );

    expect((await pagar(id)).status).toBe(200);
    expect(await intento(id)).toMatchObject({
      estado: 'REEMBOLSADO',
      stripeRefundId: 're_char_1',
    });
    expect(await compras(g)).toHaveLength(1);
  });

  it('clase de prueba: la ve quien nunca tuvo paquete, activa «Prueba» y no se puede comprar otra vez', async () => {
    const g = await gimnasio();
    const solaPrueba = await prueba(g);
    const p = await paquete(g);
    const cookie = await entrar(g);

    const vista = await get(g, `/yo/paquetes/${solaPrueba.id}/compra`, cookie);
    expect(vista.status).toBe(200);
    expect(vista.body).toMatchObject({
      enCola: false,
      metodos: { tarjeta: true, efectivo: false },
    });
    const id = await abrir(g, cookie, solaPrueba);
    expect((await pagar(id)).status).toBe(200);
    expect((await compras(g))[0]).toMatchObject({
      esPrueba: true,
      clasesTotales: 1,
      origen: 'EN_LINEA',
    });
    const visto = await yo(g, cookie);
    expect(visto.estadoPaquete).toBe('PRUEBA');
    expect(visto.pruebaYaUsada).toBe(true);

    // Ya no la ve, y pedirla otra vez (o verla) es un 409 claro; otro paquete sí se puede.
    const lista = (await get(g, '/yo/paquetes', cookie)).body;
    expect(lista.map((x: { id: string }) => x.id)).not.toContain(solaPrueba.id);
    const otra = await iniciar(g, cookie, solaPrueba);
    expect([otra.status, otra.body.code]).toEqual([409, 'PRUEBA_YA_USADA']);
    expect(
      (await get(g, `/yo/paquetes/${solaPrueba.id}/compra`, cookie)).body.code,
    ).toBe('PRUEBA_YA_USADA');
    expect((await iniciar(g, cookie, p)).status).toBe(200);
  });

  it('la prueba no es para quien ya tuvo un paquete confirmado (en recepción también cuenta), ni la ve', async () => {
    const g = await gimnasio();
    const solaPrueba = await prueba(g);
    const p = await paquete(g);
    const cookie = await entrar(g);
    expect((await vender(g, p)).status).toBe(201);

    const lista = (await get(g, '/yo/paquetes', cookie)).body;
    expect(lista.map((x: { id: string }) => x.id)).not.toContain(solaPrueba.id);
    expect((await yo(g, cookie)).pruebaYaUsada).toBe(false);
    const r = await iniciar(g, cookie, solaPrueba);
    expect([r.status, r.body.code]).toEqual([409, 'PRUEBA_YA_USADA']);
    expect(await s.h.prisma.intentoPagoPaquete.count()).toBe(0);
  });

  it('dos pestañas comprando la prueba a la vez: solo hay una prueba y la otra se reembolsa', async () => {
    const g = await gimnasio();
    const solaPrueba = await prueba(g);
    const cookie = await entrar(g);
    avanzar(300); // el límite de códigos por teléfono
    const otraPestana = await entrar(g);

    const [a, b] = await Promise.all([
      iniciar(g, cookie, solaPrueba),
      iniciar(g, otraPestana, solaPrueba),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    // Un solo intento abierto por socio: el otro quedó cancelado.
    const intentos = await s.h.prisma.intentoPagoPaquete.findMany();
    expect(intentos).toHaveLength(2);
    expect(intentos.filter((i) => i.estado === 'PENDIENTE')).toHaveLength(1);
    expect(intentos.filter((i) => i.estado === 'CANCELADO')).toHaveLength(1);

    // Aun así, las dos pestañas terminan de pagar: la primera confirmación gana, la otra se reembolsa.
    expect((await pagar(a.body.id)).status).toBe(200);
    expect((await pagar(b.body.id)).status).toBe(200);
    const filas = await compras(g);
    expect(filas).toHaveLength(1);
    expect(filas[0].esPrueba).toBe(true);
    const estados = (await s.h.prisma.intentoPagoPaquete.findMany())
      .map((i) => i.estado)
      .sort();
    expect(estados).toEqual(['PAGADO', 'REEMBOLSADO']);
    expect(
      await s.h.prisma.intentoPagoPaquete.findFirst({
        where: { estado: 'REEMBOLSADO' },
      }),
    ).toMatchObject({
      motivoReembolso: 'PRUEBA_NO_VALIDA',
    });
    expect(s.h.fakes.refundsCreate).toHaveBeenCalledTimes(1);
  });

  it('abrir otro pago cancela el cobro anterior sin pagar', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12', precio: 1190 });
    const cookie = await entrar(g);
    const primero = await abrir(g, cookie, p);
    const segundo = await abrir(g, cookie, otro);
    expect((await intento(primero)).estado).toBe('CANCELADO');
    expect((await intento(segundo)).estado).toBe('PENDIENTE');
    expect(s.h.fakes.paymentIntentsCancel).toHaveBeenCalledWith(
      (await intento(primero)).stripePaymentIntentId,
    );
  });

  it('un intento sin pagar caduca a las 2 horas, no cuenta en nada y libera al socio', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, p);
    const pagos = s.h.app.get(PagosGimnasioService);

    avanzar(2 * 3600 - 60);
    expect((await pagos.caducar()).cancelados).toBe(0);
    expect((await intento(id)).estado).toBe('PENDIENTE');
    avanzar(120);
    expect((await pagos.caducar()).cancelados).toBe(1);
    const cerrado = await intento(id);
    expect(cerrado).toMatchObject({ estado: 'CANCELADO', pendienteDe: null });
    expect(s.h.fakes.piStore.get(cerrado.stripePaymentIntentId!).status).toBe(
      'canceled',
    );
    expect(await compras(g)).toHaveLength(0);
    expect((await yo(g, cookie)).estadoPaquete).toBe('SIN_PAQUETE');
    expect((await get(g, `/yo/pagos/${id}`, cookie)).body.estado).toBe(
      'CANCELADO',
    );
    expect(s.h.fakes.refundsCreate).not.toHaveBeenCalled();
    // Repetir el mismo intento (misma llave) ya vencido no abre un formulario.
    const mismo = await post(
      g,
      '/yo/pagos',
      { paqueteId: p.id, precio: '890.00', llave: cerrado.llave },
      cookie,
    );
    expect(mismo.body.estado).toBe('CANCELADO');
    expect(mismo.body.clientSecret).toBeNull();
    // Y puede volver a intentarlo con otra llave.
    expect((await iniciar(g, cookie, p)).status).toBe(200);
  });

  it('un cobro que Stripe ya pagó no se cancela al caducar: lo cierra el pago', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, p);
    s.h.fakes.piStore.get((await intento(id)).stripePaymentIntentId!).status =
      'succeeded';
    avanzar(3 * 3600);
    expect((await s.h.app.get(PagosGimnasioService).caducar()).cancelados).toBe(
      0,
    );
    expect((await intento(id)).estado).toBe('PENDIENTE');
    expect(
      (await postWebhook(s.h, await eventoDe('payment_intent.succeeded', id)))
        .status,
    ).toBe(200);
    expect((await intento(id)).estado).toBe('PAGADO');
    expect(await compras(g)).toHaveLength(1);
  });

  it('si el webhook tarda, consultar el resultado confirma un pago que Stripe ya cobró (una sola vez)', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, p);
    expect((await get(g, `/yo/pagos/${id}`, cookie)).body.estado).toBe(
      'PENDIENTE',
    );
    s.h.fakes.piStore.get((await intento(id)).stripePaymentIntentId!).status =
      'succeeded';
    const [a, b] = await Promise.all([
      get(g, `/yo/pagos/${id}`, cookie),
      get(g, `/yo/pagos/${id}`, cookie),
    ]);
    expect([a.body.estado, b.body.estado]).toEqual(['PAGADO', 'PAGADO']);
    expect(
      (await postWebhook(s.h, await eventoDe('payment_intent.succeeded', id)))
        .status,
    ).toBe(200);
    expect(await compras(g)).toHaveLength(1);
  });

  it('una solicitud pendiente de efectivo se descarta al pagar otro paquete con tarjeta', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const otro = await paquete(g, { nombre: 'Paquete 12', precio: 1190 });
    const cookie = await entrar(g);
    const pedida = await post(
      g,
      '/yo/solicitudes',
      { paqueteId: p.id, precio: '890.00', llave: llave() },
      cookie,
    );
    expect(pedida.status).toBe(201);
    expect((await g.panel().get('/gimnasio/solicitudes')).body).toHaveLength(1);

    const id = await abrir(g, cookie, otro);
    expect((await pagar(id)).status).toBe(200);
    const solicitud = await s.h.prisma.solicitudPaquete.findUniqueOrThrow({
      where: { id: pedida.body.id },
    });
    expect(solicitud).toMatchObject({
      estado: 'DESCARTADA',
      pendienteDe: null,
      motivo: 'Se pagó otro paquete con tarjeta.',
      compraId: null,
    });
    expect((await g.panel().get('/gimnasio/solicitudes')).body).toHaveLength(0);
    expect((await yo(g, cookie)).solicitud).toBeNull();
    expect(await compras(g)).toHaveLength(1);
  });

  it('«Deshacer» y «Anular» se bloquean en una compra con tarjeta; en una de recepción siguen igual', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, p);
    await pagar(id);
    const enLinea = (await compras(g))[0];

    for (const accion of ['anular', 'deshacer']) {
      const r = await g
        .panel()
        .post(`/gimnasio/compras/${enLinea.id}/${accion}`, {
          motivo: 'Prueba de bloqueo',
        });
      expect([r.status, r.body.code]).toEqual([409, 'REEMBOLSO_CON_TARJETA']);
      expect(r.body.message).toMatch(/Pagos/);
    }
    expect((await compras(g))[0].estado).toBe('CONFIRMADA');

    const recepcion = await vender(g, p);
    expect(recepcion.status).toBe(201);
    const ultima = (await compras(g)).find((c) => c.origen === 'RECEPCION')!;
    expect(ultima.estado).toBe('CONFIRMADA');
    const anulada = await g
      .panel()
      .post(`/gimnasio/compras/${ultima.id}/anular`, {
        motivo: 'Devuelto en efectivo',
      });
    expect(anulada.status).toBe(201);
  });

  it('el pago de un socio no lo ve otro socio ni otro gimnasio', async () => {
    const g = await gimnasio();
    const otroGym = await gimnasio({ slug: 'gym-otro' });
    const p = await paquete(g);
    const cookie = await entrar(g);
    const otraCookie = await entrar(g, '5599998888', 'Luis');
    const id = await abrir(g, cookie, p);
    expect((await get(g, `/yo/pagos/${id}`, otraCookie)).status).toBe(404);
    const ajeno = await entrar(otroGym, '5511112222', 'Eva');
    expect((await get(otroGym, `/yo/pagos/${id}`, ajeno)).status).toBe(404);
    expect((await get(g, `/yo/pagos/${id}`)).status).toBe(401);
  });

  it('el webhook compartido: un cobro de gimnasio sin intento o de otro negocio no hace nada y responde 200', async () => {
    const g = await gimnasio();
    const p = await paquete(g);
    const cookie = await entrar(g);
    const id = await abrir(g, cookie, p);
    const i = await intento(id);
    s.h.fakes.piStore.get(i.stripePaymentIntentId!).status = 'succeeded';

    // Cobro desconocido.
    const huerfano = await eventoDe('payment_intent.succeeded', id, {
      piId: 'pi_desconocido',
      metadata: { intentoId: 'no-existe' },
    });
    expect((await postWebhook(s.h, huerfano)).status).toBe(200);
    // El cobro dice ser de otro negocio.
    const ajeno = await eventoDe('payment_intent.succeeded', id, {
      metadata: { tenantId: 'otro-negocio' },
    });
    expect((await postWebhook(s.h, ajeno)).status).toBe(200);
    expect(await compras(g)).toHaveLength(0);
    expect((await intento(id)).estado).toBe('PENDIENTE');
    // Un pago rechazado no cierra el intento (puede probar otra tarjeta).
    expect(
      (
        await postWebhook(
          s.h,
          await eventoDe('payment_intent.payment_failed', id),
        )
      ).status,
    ).toBe(200);
    expect((await intento(id)).estado).toBe('PENDIENTE');
    expect(await s.h.prisma.order.count()).toBe(0);
    expect(await s.h.prisma.payment.count()).toBe(0);
  });

  describe('Ajustes › Pagos (Stripe del gimnasio)', () => {
    it('solo el Dueño; sin conectar → en proceso → conectada', async () => {
      const g = await gimnasio({ stripe: false });
      const dueno = await g.panel().get('/gimnasio/ajustes/pagos');
      expect(dueno.status).toBe(200);
      expect(dueno.body).toMatchObject({ estado: 'SIN_CONECTAR' });
      for (const api of [g.gerente, g.operador]) {
        expect((await api().get('/gimnasio/ajustes/pagos')).status).toBe(403);
        expect(
          (await api().post('/gimnasio/ajustes/pagos/conectar', {})).status,
        ).toBe(403);
      }

      // Cuenta creada pero Stripe todavía no habilita cobros.
      await s.h.prisma.tenant.update({
        where: { id: g.tenant.id },
        data: { stripeAccountId: 'acct_proceso' },
      });
      const cuenta = (activos: 'active' | 'pending') => ({
        configuration: {
          merchant: { capabilities: { card_payments: { status: activos } } },
          recipient: {
            capabilities: { stripe_balance: { payouts: { status: activos } } },
          },
        },
      });
      const retrieve = jest.fn().mockResolvedValue(cuenta('pending'));
      (
        s.h.stripe.v2.core.accounts as unknown as { retrieve: unknown }
      ).retrieve = retrieve;
      expect(
        (await g.panel().get('/gimnasio/ajustes/pagos')).body,
      ).toMatchObject({ estado: 'EN_PROCESO' });
      expect(
        (
          await s.h.prisma.tenant.findUniqueOrThrow({
            where: { id: g.tenant.id },
          })
        ).stripeChargesEnabled,
      ).toBe(false);

      retrieve.mockResolvedValue(cuenta('active'));
      expect(
        (await g.panel().get('/gimnasio/ajustes/pagos')).body,
      ).toMatchObject({ estado: 'CONECTADA', depositosHabilitados: true });
      expect(
        (
          await s.h.prisma.tenant.findUniqueOrThrow({
            where: { id: g.tenant.id },
          })
        ).stripeChargesEnabled,
      ).toBe(true);
      // Ya conectada, la tienda ofrece la tarjeta.
      expect((await get(g, '')).body.tarjetaDisponible).toBe(true);
    });

    it('«Conectar» da la liga de Stripe y regresa a Ajustes › Pagos del gimnasio', async () => {
      const g = await gimnasio({ stripe: false });
      await s.h.prisma.tenant.update({
        where: { id: g.tenant.id },
        data: { stripeAccountId: 'acct_proceso' },
      });
      const crear = jest
        .fn()
        .mockResolvedValue({ url: 'https://connect.stripe.test/onboarding' });
      (
        s.h.stripe.v2.core.accountLinks as unknown as { create: unknown }
      ).create = crear;
      const r = await g.panel().post('/gimnasio/ajustes/pagos/conectar', {});
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ url: 'https://connect.stripe.test/onboarding' });
      expect(crear).toHaveBeenCalledTimes(1);
    });
  });
});
