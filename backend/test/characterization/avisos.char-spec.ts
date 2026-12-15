import request from 'supertest';
import type { Job } from 'bullmq';
import { NotificacionesProcessor } from '../../src/notificaciones/queue/notificaciones.processor';
import type { NotificacionProvidersRegistry } from '../../src/notificaciones/providers/notificacion-providers.registry';
import type { NotificacionJobData } from '../../src/notificaciones/queue/notificacion-job.type';
import { TelegramTokenService } from '../../src/notificaciones/telegram/telegram-token.service';
import { waitForCalls } from './harness';
import { bodyCheckout, postCheckout, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import { registrarYVerificar } from './registro-helpers';

// Paso 7 del alta («Cómo te enteras»), Ajustes → Notificaciones y la alerta: nadie se queda sin saber de sus pedidos.
const SECRETO = 'secreto-de-webhook';

describe('Avisos de pedido nuevo', () => {
  const s = usarSuite();
  const anon = () => request(s.h.app.getHttpServer());
  const envioTelegram = jest.fn();
  let previo: Record<string, string | undefined>;
  let fetchFalso: jest.SpyInstance;

  beforeEach(() => {
    previo = { ...process.env };
    process.env.TELEGRAM_BOT_TOKEN = 'bot-token-falso';
    process.env.TELEGRAM_BOT_USERNAME = 'aelika_pruebas_bot';
    process.env.TELEGRAM_WEBHOOK_SECRET = SECRETO;
    // El almacén de tokens real vive en Redis: aquí, en memoria y con la misma regla de un solo uso.
    const tokens = new Map<string, string>();
    let n = 0;
    Object.assign(s.h.app.get(TelegramTokenService), {
      generar: (tenantId: string) => {
        const token = `token-${++n}`;
        tokens.set(token, tenantId);
        return Promise.resolve(token);
      },
      resolverYConsumir: (token: string) => {
        const tenantId = tokens.get(token) ?? null;
        tokens.delete(token);
        return Promise.resolve(tenantId);
      },
    });
    // La respuesta del bot al chat no sale a la red.
    fetchFalso = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}'));
    envioTelegram.mockReset().mockResolvedValue({ exito: true });
  });

  afterEach(() => {
    fetchFalso.mockRestore();
    for (const k of [
      'TELEGRAM_BOT_TOKEN',
      'TELEGRAM_BOT_USERNAME',
      'TELEGRAM_WEBHOOK_SECRET',
    ])
      process.env[k] = previo[k] ?? '';
  });

  /** Dueño nuevo que ya pasó los pasos 4 a 6 (aquí directo en la base): está en el paso 7. */
  async function duenoEnPaso7(slug: string) {
    const email = `${slug}@avisos.mx`;
    const sesion = await registrarYVerificar(s.h, {
      email,
      nombreNegocio: slug,
      slug,
    });
    const tenant = await s.h.prisma.tenant.update({
      where: { slug },
      data: { pasoAlta: 7 },
    });
    const auth = { Authorization: `Bearer ${sesion.accessToken}` };
    const estado = () => anon().get('/tenant/alta/avisos').set(auth);
    const guardar = (body: Record<string, unknown>) =>
      anon().put('/tenant/alta/avisos').set(auth).send(body);
    const conectar = () =>
      anon().post('/notificaciones/telegram/conectar').set(auth);
    const login = () =>
      anon()
        .post('/auth/login')
        .send({ email, password: 'contrasena-larga-1234' });
    return { tenant, email, auth, estado, guardar, conectar, login };
  }

  const iniciarEnTelegram = (url: string, chatId: number) =>
    anon()
      .post('/notificaciones/telegram/webhook')
      .set('x-telegram-bot-api-secret-token', SECRETO)
      .send({
        message: {
          text: `/start ${new URL(url).searchParams.get('start')}`,
          chat: { id: chatId },
        },
      })
      .expect(200);

  const eventos = (tenantId: string) =>
    s.h.prisma.notificacionEventoConfig.findMany({
      where: { tenantId },
      include: { canalConfig: true },
      orderBy: { id: 'asc' },
    });

  /** Procesa lo encolado con el procesador real y proveedores falsos. */
  async function despachar() {
    const enviados: { canal: string; destinatario: string }[] = [];
    const procesador = new NotificacionesProcessor(s.h.prisma, {
      get: (canal: string) => ({
        enviar: (destinatario: string) => {
          enviados.push({ canal, destinatario });
          return Promise.resolve({ exito: true });
        },
      }),
    } as unknown as NotificacionProvidersRegistry);
    for (const [, data] of s.h.fakes.queueAdd.mock.calls)
      await procesador.process({ id: 'j', data } as Job<NotificacionJobData>);
    return enviados;
  }

  /** Publica la tienda del negocio y entra un pedido pagado en efectivo. */
  async function llegaUnPedido(tenantId: string, slug: string) {
    await s.h.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        estadoTienda: 'PUBLICADA',
        diasMaxAgendarPickup: 7,
        anticipacionPickupMinutos: 0,
        aceptaEfectivo: true,
        horarioAtencion: Object.fromEntries(
          [
            'lunes',
            'martes',
            'miercoles',
            'jueves',
            'viernes',
            'sabado',
            'domingo',
          ].map((dia) => [
            dia,
            { abierto: true, apertura: '00:00', cierre: '23:59' },
          ]),
        ),
      },
    });
    const categoria = await s.h.prisma.category.create({
      data: { tenantId, nombre: 'Pan' },
    });
    const producto = await s.h.prisma.product.create({
      data: {
        tenantId,
        categoryId: categoria.id,
        nombre: 'Concha',
        precio: 20,
      },
    });
    const pedido = await postCheckout(
      s.h,
      slug,
      bodyCheckout(s.base, {
        items: [{ productId: producto.id, cantidad: 1 }],
      }),
    );
    expect([pedido.status, pedido.body.message]).toEqual([201, undefined]);
    await waitForCalls(s.h.fakes.queueAdd);
  }

  it('arranca con correo de la cuenta por poner y Telegram sin conectar; consultar no crea nada', async () => {
    const d = await duenoEnPaso7('inicio-avisos');
    const r = await d.estado();
    expect(r.body).toEqual({
      aplica: true,
      algunCanal: false,
      correo: { activo: false, destino: '', bloqueado: false },
      telegram: {
        activo: false,
        bloqueado: false,
        conectado: false,
        disponible: true,
        canalId: null,
      },
      pasoAlta: 7,
    });
    expect(await eventos(d.tenant.id)).toEqual([]);
    expect((await d.login()).body.pasoAlta).toBe(7);
  });

  it('exige al menos un canal utilizable: nada elegido, Telegram sin conectar o correo mal escrito no avanzan', async () => {
    const d = await duenoEnPaso7('sin-canal');
    for (const body of [
      { correo: false, telegram: false },
      { correo: false, telegram: true },
    ]) {
      const r = await d.guardar(body);
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('SIN_CANAL_DE_AVISO');
    }
    for (const correoDestino of ['', 'sin-arroba', 'a@b']) {
      const r = await d.guardar({
        correo: true,
        correoDestino,
        telegram: false,
      });
      expect(r.body.code).toBe('CORREO_AVISOS_INVALIDO');
    }
    expect((await d.estado()).body.pasoAlta).toBe(7);
    expect(await eventos(d.tenant.id)).toEqual([]);
  });

  it('con el correo por defecto queda activado «Pedido recibido» y el primer pedido llega a ese correo', async () => {
    const d = await duenoEnPaso7('solo-correo');
    const r = await d.guardar({
      correo: true,
      correoDestino: ` ${d.email} `,
      telegram: false,
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      pasoAlta: 8,
      algunCanal: true,
      correo: { activo: true, destino: d.email },
    });
    expect(
      (await eventos(d.tenant.id)).map((e) => [
        e.evento,
        e.audiencia,
        e.canalConfig.tipo,
        e.activo,
      ]),
    ).toEqual([['PEDIDO_RECIBIDO', 'NEGOCIO', 'CORREO', true]]);
    expect((await d.login()).body.pasoAlta).toBe(8);

    await llegaUnPedido(d.tenant.id, 'solo-correo');
    expect(await despachar()).toEqual([
      { canal: 'CORREO', destinatario: d.email },
    ]);
  });

  it('un correo distinto para avisos no cambia el de inicio de sesión ni el de Stripe', async () => {
    const d = await duenoEnPaso7('otro-correo');
    const antes = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { id: d.tenant.id },
    });
    await d
      .guardar({ correo: true, correoDestino: 'cocina@x.mx', telegram: false })
      .expect(200);
    const despues = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { id: d.tenant.id },
    });
    expect(despues.stripeContactEmail).toBe(antes.stripeContactEmail);
    expect((await d.login()).status).toBe(201);
  });

  it('conectar Telegram se refleja sin guardar nada más, queda activado y recibe el pedido', async () => {
    const d = await duenoEnPaso7('con-telegram');
    const enlace = await d.conectar();
    expect(enlace.status).toBe(201);
    expect(enlace.body.venceEnSegundos).toBe(900);
    expect((await d.estado()).body.telegram.conectado).toBe(false);

    await iniciarEnTelegram(enlace.body.url, 555);
    // Es lo que la pantalla consulta mientras espera.
    expect((await d.estado()).body.telegram).toMatchObject({
      conectado: true,
      activo: true,
    });

    const r = await d.guardar({ correo: false, telegram: true });
    expect(r.status).toBe(200);
    await llegaUnPedido(d.tenant.id, 'con-telegram');
    expect(await despachar()).toEqual([
      { canal: 'TELEGRAM', destinatario: '555' },
    ]);
  });

  it('el enlace sirve una sola vez y solo para el negocio que lo pidió', async () => {
    const a = await duenoEnPaso7('negocio-a');
    const b = await duenoEnPaso7('negocio-b');
    const { url } = (await a.conectar()).body;
    await iniciarEnTelegram(url, 111);
    await iniciarEnTelegram(url, 999);
    expect((await b.estado()).body.telegram.conectado).toBe(false);
    const canales = await s.h.prisma.notificacionCanalConfig.findMany({
      where: { tipo: 'TELEGRAM' },
    });
    expect(canales.map((c) => [c.tenantId, c.config])).toEqual([
      [a.tenant.id, { chatId: '111' }],
    ]);
  });

  it('sin bot configurado lo dice con claridad y deja seguir con correo', async () => {
    process.env.TELEGRAM_BOT_USERNAME = '';
    const d = await duenoEnPaso7('sin-bot');
    expect((await d.estado()).body.telegram.disponible).toBe(false);
    const enlace = await d.conectar();
    expect(enlace.status).toBe(503);
    expect(enlace.body.code).toBe('TELEGRAM_NO_CONFIGURADO');
    await d
      .guardar({ correo: true, correoDestino: d.email, telegram: false })
      .expect(200);
  });

  it('solo el Dueño consulta, conecta o cambia canales', async () => {
    for (const rol of ['GERENTE', 'OPERADOR'] as const) {
      const api = apiRol(s.h, s.base, rol);
      for (const r of [
        await api.get('/notificaciones/pedido-nuevo'),
        await api
          .put('/notificaciones/pedido-nuevo')
          .send({ correo: true, correoDestino: 'x@y.mx', telegram: false }),
        await api.get('/tenant/alta/avisos'),
        await api.post('/notificaciones/telegram/conectar'),
      ])
        expect(r.status).toBe(403);
    }
  });

  it('un negocio sin ningún canal queda marcado para la alerta; al desconectar y apagar el correo, también', async () => {
    const d = await duenoEnPaso7('alerta');
    const alerta = async () =>
      (await anon().get('/notificaciones/pedido-nuevo').set(d.auth)).body;
    expect(await alerta()).toMatchObject({ aplica: true, algunCanal: false });
    await iniciarEnTelegram((await d.conectar()).body.url, 7);
    expect((await alerta()).algunCanal).toBe(true);
    await anon()
      .delete(
        `/notificaciones/canales/${(await alerta()).telegram.canalId as string}`,
      )
      .set(d.auth)
      .expect(200);
    expect((await alerta()).algunCanal).toBe(false);
  });

  it('un negocio que ya existía no cambia: ni canales, ni eventos, ni envíos', async () => {
    const dueno = apiRol(s.h, s.base, 'DUENO');
    const tenantId = s.base.tenant.id;
    const foto = async () => ({
      canales: await s.h.prisma.notificacionCanalConfig.findMany({
        where: { tenantId },
        orderBy: { id: 'asc' },
      }),
      eventos: await eventos(tenantId),
      pasoAlta: (
        await s.h.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })
      ).pasoAlta,
    });
    const antes = await foto();
    expect(antes.pasoAlta).toBeNull();
    await dueno.get('/notificaciones/pedido-nuevo').expect(200);
    expect((await dueno.get('/tenant/alta/avisos')).body.pasoAlta).toBeNull();
    const r = await dueno
      .put('/tenant/alta/avisos')
      .send({ correo: true, correoDestino: 'x@y.mx', telegram: false });
    expect(r.status).toBe(409);
    expect(await foto()).toEqual(antes);
    expect(s.h.fakes.queueAdd).not.toHaveBeenCalled();
    expect(s.h.fakes.correoEnviar).not.toHaveBeenCalled();
  });

  it('guardar en Ajustes conserva el remitente y los demás eventos', async () => {
    const dueno = apiRol(s.h, s.base, 'DUENO');
    const tenantId = s.base.tenant.id;
    await s.h.prisma.notificacionEventoConfig.deleteMany({
      where: { tenantId },
    });
    await s.h.prisma.notificacionCanalConfig.deleteMany({
      where: { tenantId },
    });
    const canal = await s.h.prisma.notificacionCanalConfig.create({
      data: {
        tenantId,
        tipo: 'CORREO',
        config: { nombreRemitente: 'Mi Café', correoDestino: 'viejo@x.mx' },
      },
    });
    await s.h.prisma.notificacionEventoConfig.create({
      data: {
        tenantId,
        evento: 'PEDIDO_CONFIRMADO',
        audiencia: 'CLIENTE',
        canalConfigId: canal.id,
      },
    });
    await dueno
      .put('/notificaciones/pedido-nuevo')
      .send({ correo: true, correoDestino: 'nuevo@x.mx', telegram: false })
      .expect(200);
    const despues = await eventos(tenantId);
    expect(despues.map((e) => e.evento).sort()).toEqual([
      'PEDIDO_CONFIRMADO',
      'PEDIDO_RECIBIDO',
    ]);
    expect(despues[0].canalConfig.config).toEqual({
      nombreRemitente: 'Mi Café',
      correoDestino: 'nuevo@x.mx',
    });
  });

  it('mayoreo no usa este aviso: sin alerta y sin poder guardarlo', async () => {
    await s.h.prisma.tenant.update({
      where: { id: s.base.tenant.id },
      data: { tipoStorefront: 'RETAIL_B2B' },
    });
    const dueno = apiRol(s.h, s.base, 'DUENO');
    expect((await dueno.get('/notificaciones/pedido-nuevo')).body.aplica).toBe(
      false,
    );
    await dueno
      .put('/notificaciones/pedido-nuevo')
      .send({ correo: true, correoDestino: 'x@y.mx', telegram: false })
      .expect(403);
  });

  /** Deja al negocio semilla (ya existente) solo con los canales que pida la prueba. */
  async function sinCanales() {
    const tenantId = s.base.tenant.id;
    await s.h.prisma.notificacionEventoConfig.deleteMany({
      where: { tenantId },
    });
    await s.h.prisma.notificacionCanalConfig.deleteMany({
      where: { tenantId },
    });
    const canal = (data: {
      tipo: 'CORREO' | 'TELEGRAM';
      config: object;
      activo?: boolean;
      conectado?: boolean;
    }) =>
      s.h.prisma.notificacionCanalConfig.create({
        data: { tenantId, ...data },
      });
    const evento = (
      canalConfigId: string,
      nombre: 'PEDIDO_RECIBIDO' | 'PEDIDO_CONFIRMADO' | 'PAGO_CONFIRMADO',
      audiencia: 'NEGOCIO' | 'CLIENTE',
    ) =>
      s.h.prisma.notificacionEventoConfig.create({
        data: { tenantId, canalConfigId, evento: nombre, audiencia },
      });
    const foto = async () => ({
      canales: await s.h.prisma.notificacionCanalConfig.findMany({
        where: { tenantId },
        orderBy: { id: 'asc' },
      }),
      eventos: await eventos(tenantId),
    });
    return { canal, evento, foto };
  }

  it('Telegram con chat pero marcado como no conectado: recibe, no hay alerta y guardar no se lo apaga', async () => {
    const { canal, evento, foto } = await sinCanales();
    const tg = await canal({
      tipo: 'TELEGRAM',
      config: { chatId: '321' },
      conectado: false,
    });
    await evento(tg.id, 'PEDIDO_RECIBIDO', 'NEGOCIO');
    const dueno = apiRol(s.h, s.base, 'DUENO');
    const estado = (await dueno.get('/notificaciones/pedido-nuevo')).body;
    expect(estado).toMatchObject({
      algunCanal: true,
      telegram: { activo: true, conectado: true },
    });
    const antes = (await foto()).eventos;
    await dueno
      .put('/notificaciones/pedido-nuevo')
      .send({ correo: false, telegram: estado.telegram.activo })
      .expect(200);
    expect((await foto()).eventos).toEqual(antes);
    s.h.fakes.queueAdd.mockClear();
    s.h.fakes.queueAdd.mock.calls.push([
      'despachar',
      {
        tenantId: s.base.tenant.id,
        evento: 'PEDIDO_RECIBIDO',
        mensaje: { asunto: 'a', texto: 'b' },
      },
    ]);
    expect(await despachar()).toEqual([
      { canal: 'TELEGRAM', destinatario: '321' },
    ]);
  });

  it('un canal de correo apagado no se reactiva ni enciende los correos a clientes', async () => {
    const { canal, evento, foto } = await sinCanales();
    const correo = await canal({
      tipo: 'CORREO',
      activo: false,
      config: { nombreRemitente: 'Mi Café', correoDestino: 'yo@x.mx' },
    });
    await evento(correo.id, 'PEDIDO_CONFIRMADO', 'CLIENTE');
    const tg = await canal({ tipo: 'TELEGRAM', config: { chatId: '5' } });
    const dueno = apiRol(s.h, s.base, 'DUENO');
    const guardar = (correoElegido: boolean) =>
      dueno.put('/notificaciones/pedido-nuevo').send({
        correo: correoElegido,
        correoDestino: 'otro@x.mx',
        telegram: true,
      });
    expect(
      (await dueno.get('/notificaciones/pedido-nuevo')).body.correo,
    ).toMatchObject({ activo: false, bloqueado: true });

    const antes = await foto();
    const rechazo = await guardar(true);
    expect(rechazo.status).toBe(409);
    expect(rechazo.body.code).toBe('CANAL_DE_AVISO_BLOQUEADO');
    expect(await foto()).toEqual(antes);

    // Guardar lo demás solo agrega «Pedido recibido» en Telegram; el canal de correo queda idéntico.
    await guardar(false).expect(200);
    const despues = await foto();
    expect(despues.canales).toEqual(antes.canales);
    expect(
      despues.eventos.map((e) => [e.evento, e.canalConfigId, e.activo]).sort(),
    ).toEqual(
      [
        ['PEDIDO_CONFIRMADO', correo.id, true],
        ['PEDIDO_RECIBIDO', tg.id, true],
      ].sort(),
    );
  });

  it('un correo sin remitente con correos a clientes encendidos no se completa: empezarían a salir', async () => {
    const { canal, evento, foto } = await sinCanales();
    const correo = await canal({ tipo: 'CORREO', config: {} });
    await evento(correo.id, 'PEDIDO_CONFIRMADO', 'CLIENTE');
    const antes = await foto();
    await apiRol(s.h, s.base, 'DUENO')
      .put('/notificaciones/pedido-nuevo')
      .send({ correo: true, correoDestino: 'yo@x.mx', telegram: false })
      .expect(409);
    expect(await foto()).toEqual(antes);
  });

  it('guardar no cambia los correos a clientes que el negocio dejó apagados ni sus otros avisos', async () => {
    const { canal, evento, foto } = await sinCanales();
    const correo = await canal({
      tipo: 'CORREO',
      config: { nombreRemitente: 'Mi Café' },
    });
    const apagado = await evento(correo.id, 'PEDIDO_CONFIRMADO', 'CLIENTE');
    await s.h.prisma.notificacionEventoConfig.update({
      where: { id: apagado.id },
      data: { activo: false },
    });
    await evento(correo.id, 'PAGO_CONFIRMADO', 'NEGOCIO');
    const dueno = apiRol(s.h, s.base, 'DUENO');
    const otros = async () =>
      (await foto()).eventos
        .filter((e) => e.evento !== 'PEDIDO_RECIBIDO')
        .map((e) => [e.evento, e.activo])
        .sort();
    const antes = await otros();
    await dueno
      .put('/notificaciones/pedido-nuevo')
      .send({ correo: true, correoDestino: 'yo@x.mx', telegram: false })
      .expect(200);
    expect(await otros()).toEqual(antes);
  });
});
