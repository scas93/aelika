// @nestjs/schedule es solo ESM y el jest unitario no lo transpila; aquí basta con sus decoradores vacíos.
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: { EVERY_HOUR: '0 * * * *' },
}));

import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import {
  EstadoCuenta,
  EstadoTienda,
  NotificacionCanalTipo,
  TipoStorefront,
} from '../../generated/prisma/enums';
import * as monitoreo from '../monitoreo/monitoreo';
import { StripeWebhookController } from '../webhooks/stripe-webhook.controller';
import { RevisionCobrosService } from '../monitoreo/revision-cobros.service';
import { ReglaBarridoService } from '../notificaciones-reglas/regla-barrido.service';
import { InternalService } from '../internal/internal.service';
import { DiasSinEntregaGuard } from '../dias-sin-entrega/dias-sin-entrega.guard';
import {
  TenantB2bPanelGuard,
  TenantB2bPublicGuard,
  TenantB2cPublicGuard,
} from '../pedidos-b2b/tenant-b2b.guard';
import { NotificacionEventoConfigService } from '../notificaciones/notificacion-evento-config.service';
import { NotificacionCanalConfigService } from '../notificaciones/notificacion-canal-config.service';
import {
  exigirCanalPermitido,
  exigirEventoPermitido,
} from '../notificaciones/notificacion-reglas-negocio';
import { aplicaAvisoPedidoNuevo } from '../notificaciones/aviso-pedido-nuevo';
import { canalDeNegocio } from '../clientes/cliente-b2b';
import { estadoCuentaInicial } from '../plataforma/cuenta';
import { buildStorefrontUrl } from './storefront-url';
import { estadoInicialTienda } from './tienda-estado';
import {
  CODIGO_TIPO_NO_SOPORTADO,
  REPORTE_TIPO_CADA_MS,
  esTipoSoportado,
} from './tipo-negocio';
import {
  TipoNegocioPanelGuard,
  TipoNegocioPublicGuard,
} from './tipo-negocio.guard';

// Un tipo que la base todavía no puede guardar (el enum solo tiene los tres conocidos): se simula en las pruebas.
const DESCONOCIDO = 'TIPO_FUTURO' as unknown as TipoStorefront;
const CONOCIDOS = [
  TipoStorefront.RETAIL_B2C,
  TipoStorefront.RETAIL_B2B,
  TipoStorefront.HOTEL,
];

const reportar = jest
  .spyOn(monitoreo, 'reportar')
  .mockImplementation(() => undefined);
beforeEach(() => reportar.mockClear());

const contexto = (peticion: Record<string, unknown>) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ method: 'GET', route: { path: '/x' }, ...peticion }),
    }),
  }) as unknown as ExecutionContext;
const prismaConTenant = (tenant: unknown) =>
  ({ tenant: { findUnique: jest.fn(() => Promise.resolve(tenant)) } }) as never;
const reportesDeTipo = () =>
  reportar.mock.calls.filter(([, c]) => c?.paso === 'tipo_no_soportado');

describe('tipos de negocio · quién es soportado', () => {
  it('menudeo, mayoreo y hotel sí; cualquier otro valor no', () => {
    for (const t of CONOCIDOS) expect(esTipoSoportado(t)).toBe(true);
    for (const t of [DESCONOCIDO, '', null, undefined, 42])
      expect(esTipoSoportado(t)).toBe(false);
  });
});

describe('guard del panel (TipoNegocioPanelGuard)', () => {
  const peticion = { user: { tenantId: 't1' } };

  it('tipo desconocido: 403 con código estable y un reporte al monitoreo (cada 6 h, sin datos de clientes)', async () => {
    const guard = new TipoNegocioPanelGuard(
      prismaConTenant({ slug: 'somara', tipoStorefront: DESCONOCIDO }),
    );
    const error = await guard
      .canActivate(contexto(peticion))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      statusCode: 403,
      code: CODIGO_TIPO_NO_SOPORTADO,
    });
    expect(reportesDeTipo()).toHaveLength(1);
    expect(reportesDeTipo()[0][1]).toMatchObject({
      paso: 'tipo_no_soportado',
      negocio: 'somara',
      cadaMs: REPORTE_TIPO_CADA_MS,
    });
  });

  it.each(CONOCIDOS)(
    '%s pasa igual que antes y no genera reportes',
    async (tipo) => {
      const guard = new TipoNegocioPanelGuard(
        prismaConTenant({ slug: 'x', tipoStorefront: tipo }),
      );
      await expect(guard.canActivate(contexto(peticion))).resolves.toBe(true);
      expect(reportesDeTipo()).toHaveLength(0);
    },
  );

  it('sin sesión no decide nada (lo resuelve el guard de JWT)', async () => {
    const guard = new TipoNegocioPanelGuard(prismaConTenant(null));
    await expect(guard.canActivate(contexto({}))).resolves.toBe(true);
  });
});

describe('rutas públicas por slug', () => {
  const peticion = { params: { slug: 'somara' } };

  it('lealtad pública (TipoNegocioPublicGuard): desconocido 404, conocidos pasan, slug inexistente pasa', async () => {
    await expect(
      new TipoNegocioPublicGuard(
        prismaConTenant({ tipoStorefront: DESCONOCIDO }),
      ).canActivate(contexto(peticion)),
    ).rejects.toThrow(NotFoundException);
    for (const t of CONOCIDOS) {
      await expect(
        new TipoNegocioPublicGuard(
          prismaConTenant({ tipoStorefront: t }),
        ).canActivate(contexto(peticion)),
      ).resolves.toBe(true);
    }
    await expect(
      new TipoNegocioPublicGuard(prismaConTenant(null)).canActivate(
        contexto(peticion),
      ),
    ).resolves.toBe(true);
  });

  it('catálogo y pedidos de menudeo (TenantB2cPublicGuard): solo menudeo; mayoreo, hotel y desconocido dan el 404 de un slug inexistente', async () => {
    const guard = (tipo: unknown) =>
      new TenantB2cPublicGuard(
        prismaConTenant({
          tipoStorefront: tipo,
          estadoTienda: EstadoTienda.PUBLICADA,
        }),
      );
    await expect(
      guard(TipoStorefront.RETAIL_B2C).canActivate(contexto(peticion)),
    ).resolves.toBe(true);
    for (const t of [
      TipoStorefront.RETAIL_B2B,
      TipoStorefront.HOTEL,
      DESCONOCIDO,
    ]) {
      await expect(guard(t).canActivate(contexto(peticion))).rejects.toThrow(
        NotFoundException,
      );
    }
    // Solo el desconocido deja reporte: mayoreo y hotel ya eran un rechazo normal.
    expect(reportesDeTipo()).toHaveLength(1);
  });

  it('mayoreo público y panel de mayoreo rechazan al desconocido y lo reportan', async () => {
    await expect(
      new TenantB2bPublicGuard(
        prismaConTenant({ tipoStorefront: DESCONOCIDO }),
      ).canActivate(contexto(peticion)),
    ).rejects.toThrow(NotFoundException);
    await expect(
      new TenantB2bPanelGuard(
        prismaConTenant({ slug: 'somara', tipoStorefront: DESCONOCIDO }),
      ).canActivate(contexto({ user: { tenantId: 't' } })),
    ).rejects.toThrow(ForbiddenException);
    expect(reportesDeTipo()).toHaveLength(2);
    await expect(
      new TenantB2bPanelGuard(
        prismaConTenant({
          slug: 'm',
          tipoStorefront: TipoStorefront.RETAIL_B2B,
        }),
      ).canActivate(contexto({ user: { tenantId: 't' } })),
    ).resolves.toBe(true);
  });

  it('días cerrados / sin entrega: menudeo y mayoreo pasan, hotel y desconocido 403', async () => {
    const guard = (tipo: unknown) =>
      new DiasSinEntregaGuard(
        prismaConTenant({ slug: 'x', tipoStorefront: tipo }),
      );
    const ctx = contexto({ user: { tenantId: 't' } });
    await expect(
      guard(TipoStorefront.RETAIL_B2C).canActivate(ctx),
    ).resolves.toBe(true);
    await expect(
      guard(TipoStorefront.RETAIL_B2B).canActivate(ctx),
    ).resolves.toBe(true);
    await expect(guard(TipoStorefront.HOTEL).canActivate(ctx)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(guard(DESCONOCIDO).canActivate(ctx)).rejects.toThrow(
      ForbiddenException,
    );
    expect(reportesDeTipo()).toHaveLength(1);
  });
});

describe('defaults al crear negocio o cuenta', () => {
  it('conocidos: igual que siempre', () => {
    expect(estadoInicialTienda(TipoStorefront.RETAIL_B2C)).toBe(
      EstadoTienda.BORRADOR,
    );
    expect(estadoInicialTienda(TipoStorefront.RETAIL_B2B)).toBe(
      EstadoTienda.PUBLICADA,
    );
    expect(estadoInicialTienda(TipoStorefront.HOTEL)).toBe(
      EstadoTienda.PUBLICADA,
    );
    expect(estadoCuentaInicial(TipoStorefront.RETAIL_B2C)).toBe(
      EstadoCuenta.EN_PRUEBA,
    );
    expect(estadoCuentaInicial(TipoStorefront.RETAIL_B2B)).toBe(
      EstadoCuenta.ACTIVA,
    );
    expect(estadoCuentaInicial(TipoStorefront.HOTEL)).toBe(EstadoCuenta.ACTIVA);
  });

  it('desconocido: no recibe el estado de la tienda ni de la cuenta de menudeo (400)', () => {
    expect(() => estadoInicialTienda(DESCONOCIDO)).toThrow(BadRequestException);
    expect(() => estadoCuentaInicial(DESCONOCIDO)).toThrow(BadRequestException);
  });
});

describe('canal de cliente y URL de la tienda', () => {
  it('canal: mayoreo B2B; menudeo y hotel B2C como hoy; desconocido rechazado (no cae en B2C)', () => {
    expect(canalDeNegocio(TipoStorefront.RETAIL_B2B)).toBe('B2B');
    expect(canalDeNegocio(TipoStorefront.RETAIL_B2C)).toBe('B2C');
    expect(canalDeNegocio(TipoStorefront.HOTEL)).toBe('B2C');
    expect(() => canalDeNegocio(DESCONOCIDO)).toThrow(ForbiddenException);
  });

  it('URL: menudeo y mayoreo como hoy; sin tipo conserva el link de menudeo; desconocido rechazado', () => {
    const config = {
      get: () => 'https://pide.aelika.com/tienda',
    } as unknown as ConfigService;
    expect(buildStorefrontUrl(config, 'x', TipoStorefront.RETAIL_B2C)).toBe(
      'https://pide.aelika.com/tienda/x',
    );
    expect(buildStorefrontUrl(config, 'x', TipoStorefront.RETAIL_B2B)).toBe(
      'https://pide.aelika.com/x',
    );
    expect(buildStorefrontUrl(config, 'x')).toBe(
      'https://pide.aelika.com/tienda/x',
    );
    expect(() => buildStorefrontUrl(config, 'x', DESCONOCIDO)).toThrow(
      ForbiddenException,
    );
  });
});

describe('bot-config', () => {
  const config = {
    get: () => 'https://pide.aelika.com/tienda',
  } as unknown as ConfigService;
  const prisma = {
    diaCerrado: { findMany: jest.fn(() => Promise.resolve([])) },
  } as never;
  const tenant = (tipoStorefront: unknown) =>
    ({
      id: 't',
      slug: 'x',
      nombre: 'N',
      mensajeBienvenida: null,
      horarioAtencion: null,
      ubicacion: null,
      tipoStorefront,
    }) as never;

  it('desconocido: 403, sin catálogo ni día cerrado de menudeo', async () => {
    await expect(
      new InternalService(config, prisma).getBotConfig(tenant(DESCONOCIDO)),
    ).rejects.toThrow(ForbiddenException);
    expect(reportesDeTipo()).toHaveLength(1);
  });

  it('hotel y mayoreo: igual que antes (hotel sin catálogo, mayoreo con su liga)', async () => {
    const hotel = await new InternalService(config, prisma).getBotConfig(
      tenant(TipoStorefront.HOTEL),
    );
    expect(hotel.catalogoUrl).toBeNull();
    const mayoreo = await new InternalService(config, prisma).getBotConfig(
      tenant(TipoStorefront.RETAIL_B2B),
    );
    expect(mayoreo.catalogoUrl).toBe('https://pide.aelika.com/x');
  });
});

describe('avisos y notificaciones', () => {
  it('desconocido no recibe canales ni eventos de menudeo ni de mayoreo', () => {
    expect(() =>
      exigirCanalPermitido(DESCONOCIDO, NotificacionCanalTipo.TELEGRAM),
    ).toThrow(ForbiddenException);
    expect(() =>
      exigirCanalPermitido(DESCONOCIDO, NotificacionCanalTipo.WHATSAPP),
    ).toThrow(ForbiddenException);
    expect(() =>
      exigirEventoPermitido(
        DESCONOCIDO,
        'PEDIDO_RECIBIDO',
        'NEGOCIO',
        NotificacionCanalTipo.TELEGRAM,
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      exigirEventoPermitido(
        DESCONOCIDO,
        'PEDIDO_MODIFICADO_CLIENTE',
        'NEGOCIO',
        NotificacionCanalTipo.WHATSAPP,
      ),
    ).toThrow(ForbiddenException);
    expect(aplicaAvisoPedidoNuevo(DESCONOCIDO)).toBe(false);
  });

  it('los servicios de canales y eventos rechazan al desconocido antes de leer nada', async () => {
    const tenantPrisma = {
      client: {
        notificacionCanalConfig: { findMany: jest.fn() },
        notificacionEventoConfig: { findMany: jest.fn() },
      },
    } as never;
    const prisma = {
      tenant: {
        findUniqueOrThrow: jest.fn(() =>
          Promise.resolve({ tipoStorefront: DESCONOCIDO, botWebhookUrl: null }),
        ),
      },
    } as never;
    await expect(
      new NotificacionEventoConfigService(tenantPrisma, prisma).findAll('t'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      new NotificacionCanalConfigService(tenantPrisma, prisma).findAll('t'),
    ).rejects.toThrow(ForbiddenException);
  });
});

describe('barrido de reglas por hora', () => {
  const regla = (id: string, tipoStorefront: unknown) => ({
    id,
    tenantId: `t-${id}`,
    trigger: 'ESTADO_CLIENTE',
    activa: true,
    tenant: { id: `t-${id}`, tipoStorefront },
  });

  function barrido(reglas: unknown[]) {
    const prisma = {
      regla: { findMany: jest.fn(() => Promise.resolve(reglas)) },
    } as never;
    const servicio = new ReglaBarridoService(
      prisma,
      {} as never,
      {} as never,
      {} as never,
    );
    const procesadas: string[] = [];
    jest
      .spyOn(servicio as never, 'procesarEstadoCliente' as never)
      .mockImplementation(((r: { id: string }) => {
        procesadas.push(r.id);
        return Promise.resolve();
      }) as never);
    return { servicio, procesadas };
  }

  it('omite al negocio desconocido sin error y deja intactos los de los tres tipos conocidos', async () => {
    const { servicio, procesadas } = barrido([
      regla('menudeo', TipoStorefront.RETAIL_B2C),
      regla('raro', DESCONOCIDO),
      regla('mayoreo', TipoStorefront.RETAIL_B2B),
      regla('hotel', TipoStorefront.HOTEL),
    ]);
    const stats = await servicio.ejecutarBarrido();
    expect(procesadas).toEqual(['menudeo', 'mayoreo', 'hotel']);
    expect(stats.reglasProcesadas).toBe(3);
    expect(stats.reglasConError).toBe(0);
    expect(reportesDeTipo()).toHaveLength(1);
    expect(reportesDeTipo()[0][1]).toMatchObject({ negocio: 't-raro' });
  });

  it('el resultado de los conocidos es el mismo con o sin el negocio desconocido', async () => {
    const conocidos = [
      regla('a', TipoStorefront.RETAIL_B2C),
      regla('b', TipoStorefront.RETAIL_B2B),
      regla('c', TipoStorefront.HOTEL),
    ];
    const sin = await barrido(conocidos).servicio.ejecutarBarrido();
    const con = await barrido([
      ...conocidos.slice(0, 1),
      regla('raro', DESCONOCIDO),
      ...conocidos.slice(1),
    ]).servicio.ejecutarBarrido();
    expect(con).toEqual(sin);
  });
});

describe('revisión de cobros', () => {
  const AHORA = new Date('2026-12-10T18:00:00Z');
  const hace = (m: number) => Math.floor(AHORA.getTime() / 1000) - m * 60;
  const cobro = (id: string, metadata: Record<string, string>) => ({
    id,
    status: 'succeeded',
    created: hace(30),
    latest_charge: { created: hace(30) },
    metadata,
  });

  function servicio(
    cobros: unknown[],
    tipos: Record<string, unknown>,
    falla = false,
  ) {
    const findFirst = jest.fn(() => Promise.resolve(null)); // ningún pedido: cada cobro revisado cuenta como sin confirmar
    const findUnique = jest.fn(
      ({ where }: { where: { id?: string; slug?: string } }) => {
        if (falla) return Promise.reject(new Error('base caída'));
        const llave = where.id ?? where.slug!;
        return Promise.resolve(
          llave in tipos ? { slug: llave, tipoStorefront: tipos[llave] } : null,
        );
      },
    );
    const list = jest.fn(() => ({
      async *[Symbol.asyncIterator]() {
        await Promise.resolve();
        yield* cobros;
      },
    }));
    return new RevisionCobrosService(
      { order: { findFirst }, tenant: { findUnique } } as never,
      { client: { paymentIntents: { list } } } as never,
    );
  }

  it('omite el cobro del negocio desconocido y deja igual el de los demás', async () => {
    const cobros = [
      cobro('a', { orderId: 'oa', tenantId: 'menudeo' }),
      cobro('b', { orderId: 'ob', tenantId: 'raro' }),
      cobro('c', { orderId: 'oc', slug: 'mayoreo' }),
      cobro('d', { orderId: 'od', tenantId: 'hotel' }),
    ];
    const tipos = {
      menudeo: TipoStorefront.RETAIL_B2C,
      raro: DESCONOCIDO,
      mayoreo: TipoStorefront.RETAIL_B2B,
      hotel: TipoStorefront.HOTEL,
    };
    const r = await servicio(cobros, tipos).revisar(AHORA);
    expect(r).toEqual({ revisados: 3, sinConfirmar: 3 });
    const sinPedido = reportar.mock.calls
      .filter(([, c]) => c?.paso === 'cobro_sin_pedido')
      .map(([, c]) => c?.pedidoId);
    expect(sinPedido).toEqual(['oa', 'oc', 'od']);
    expect(reportesDeTipo()).toHaveLength(1);
  });

  it('negocio que no se resuelve (sin metadata de negocio, inexistente o base caída): el cobro sigue como hoy', async () => {
    const cobros = [
      cobro('a', { orderId: 'oa' }),
      cobro('b', { orderId: 'ob', tenantId: 'no-existe' }),
    ];
    expect(await servicio(cobros, {}).revisar(AHORA)).toEqual({
      revisados: 2,
      sinConfirmar: 2,
    });
    expect(await servicio(cobros, {}, true).revisar(AHORA)).toEqual({
      revisados: 2,
      sinConfirmar: 2,
    });
    expect(reportesDeTipo()).toHaveLength(0);
  });
});

describe('webhook de Stripe con un cobro de tipo no soportado', () => {
  const evento = (type: string) => ({
    type,
    data: {
      object: { id: 'pi_1', metadata: { orderId: 'o1', slug: 'somara' } },
    },
  });

  function controlador(
    tipoOrden: string,
    tipoNegocio: unknown,
    tipo = 'payment_intent.succeeded',
  ) {
    const updateMany = jest.fn(
      ({
        where,
      }: {
        where: {
          tipo?: { in: string[] };
          tenant?: { tipoStorefront: { in: string[] } };
        };
      }) => {
        // Simula el filtro de la base: solo cuenta si el pedido es de un tipo de orden y de negocio soportados.
        const ok =
          where.tipo!.in.includes(tipoOrden) &&
          where.tenant!.tipoStorefront.in.includes(tipoNegocio as string);
        return Promise.resolve({ count: ok ? 1 : 0 });
      },
    );
    const findFirst = jest.fn(() =>
      Promise.resolve({
        id: 'o1',
        tipo: tipoOrden,
        tenant: { slug: 'somara', tipoStorefront: tipoNegocio },
      }),
    );
    const create = jest.fn();
    const prisma = { order: { updateMany, findFirst }, payment: { create } };
    const stripe = {
      client: {
        webhooks: { constructEventAsync: () => Promise.resolve(evento(tipo)) },
      },
    };
    const cola = { agregar: jest.fn(), encolar: jest.fn() };
    const c = new StripeWebhookController(
      { getOrThrow: () => 'whsec' } as never,
      prisma as never,
      stripe as never,
      cola as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { c, prisma, cola };
  }
  const req = { rawBody: Buffer.from('{}') } as never;

  it.each([
    'payment_intent.succeeded',
    'payment_intent.payment_failed',
    'payment_intent.processing',
  ])(
    '%s sobre un negocio desconocido: no actúa, avisa y responde sin error',
    async (tipo) => {
      const { c, prisma, cola } = controlador('B2C', DESCONOCIDO, tipo);
      await expect(c.handleStripeWebhook(req, 'firma')).resolves.toBeDefined();
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(Object.values(cola).every((f) => f.mock.calls.length === 0)).toBe(
        true,
      );
      expect(reportesDeTipo()).toHaveLength(1);
      expect(reportesDeTipo()[0][1]).toMatchObject({ negocio: 'somara' });
    },
  );

  it('un pedido de un tipo de orden desconocido tampoco se procesa', async () => {
    const { c } = controlador('SUSCRIPCION', TipoStorefront.RETAIL_B2C);
    await c.handleStripeWebhook(req, 'firma');
    expect(reportesDeTipo()).toHaveLength(1);
  });

  it.each([
    ['B2C', TipoStorefront.RETAIL_B2C],
    ['B2B', TipoStorefront.RETAIL_B2B],
    ['RESERVA', TipoStorefront.HOTEL],
  ])(
    'pedido %s de un negocio conocido: el filtro lo deja pasar y no se reporta nada',
    async (tipoOrden, tipoNegocio) => {
      const { c, prisma } = controlador(tipoOrden, tipoNegocio);
      prisma.order.findFirst.mockResolvedValue(null as never);
      await c.handleStripeWebhook(req, 'firma').catch(() => undefined);
      expect(prisma.order.updateMany).toHaveBeenCalled();
      expect(reportesDeTipo()).toHaveLength(0);
    },
  );
});
