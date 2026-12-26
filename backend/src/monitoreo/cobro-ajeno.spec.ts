import * as monitoreo from './monitoreo';
import { RevisionCobrosService } from './revision-cobros.service';
import { StripeWebhookController } from '../webhooks/stripe-webhook.controller';
import { PagosGimnasioService } from '../gimnasio/pagos-gimnasio.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { StripeService } from '../stripe/stripe.service';

// Cobros de prueba de otro ambiente (misma cuenta de Stripe): no se reportan. Todo lo demás se reporta como antes.

const AHORA = new Date('2026-12-10T18:00:00Z');
const HACE_MEDIA_HORA = Math.floor(AHORA.getTime() / 1000) - 30 * 60;
const PROPIO = { id: 't-propio', slug: 'gym', tipoStorefront: 'RETAIL_B2C' };

/** La base de este ambiente: solo existe `PROPIO`, y ningún cobro tiene pedido ni intento. */
function base(falla = false) {
  const findUnique = jest.fn(
    ({ where }: { where: { id?: string; slug?: string } }) => {
      if (falla) return Promise.reject(new Error('base de datos caída'));
      const existe = where.id
        ? where.id === PROPIO.id
        : where.slug === PROPIO.slug;
      return Promise.resolve(existe ? PROPIO : null);
    },
  );
  const nada = () => Promise.resolve(null);
  return {
    findUnique,
    prisma: {
      tenant: { findUnique },
      order: {
        findFirst: jest.fn(nada),
        updateMany: jest.fn(() => Promise.resolve({ count: 0 })),
      },
      intentoPagoPaquete: { findFirst: jest.fn(nada) },
    } as unknown as PrismaService,
  };
}

const tienda = (metadata: Record<string, string>) => ({
  orderId: 'orden-1',
  ...metadata,
});
const gimnasio = (metadata: Record<string, string>) => ({
  aelikaTipo: 'GIMNASIO_PAQUETE',
  intentoId: 'i-1',
  ...metadata,
});

const cobro = (metadata: Record<string, string>, livemode: boolean) => ({
  id: 'pi_1',
  status: 'succeeded',
  livemode,
  created: HACE_MEDIA_HORA,
  latest_charge: { created: HACE_MEDIA_HORA },
  metadata,
});

async function revisar(pi: unknown, falla = false) {
  const list = () => ({
    async *[Symbol.asyncIterator]() {
      await Promise.resolve();
      yield pi;
    },
  });
  const stripe = {
    client: { paymentIntents: { list } },
  } as unknown as StripeService;
  return new RevisionCobrosService(base(falla).prisma, stripe).revisar(AHORA);
}

async function webhookTienda(pi: unknown, falla = false) {
  const stripe = {
    client: {
      webhooks: {
        constructEventAsync: () =>
          Promise.resolve({
            type: 'payment_intent.succeeded',
            data: { object: pi },
          }),
      },
    },
  };
  const controlador = new StripeWebhookController(
    { getOrThrow: () => 'whsec_x' } as never,
    base(falla).prisma,
    stripe as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return controlador.handleStripeWebhook(
    { rawBody: Buffer.from('{}') } as never,
    'firma',
  );
}

async function webhookGimnasio(pi: unknown, falla = false) {
  const servicio = new PagosGimnasioService(
    base(falla).prisma,
    {} as never,
    {} as never,
  );
  await servicio.procesarEvento('payment_intent.succeeded', pi as never);
  return { received: true };
}

const caminos = [
  { nombre: 'revisión · tienda', correr: revisar, meta: tienda },
  { nombre: 'revisión · gimnasio', correr: revisar, meta: gimnasio },
  { nombre: 'webhook · tienda', correr: webhookTienda, meta: tienda },
  { nombre: 'webhook · gimnasio', correr: webhookGimnasio, meta: gimnasio },
];

describe.each(caminos)('Cobros ajenos · $nombre', ({ correr, meta }) => {
  const reportar = jest
    .spyOn(monitoreo, 'reportar')
    .mockImplementation(() => undefined);
  beforeEach(() => reportar.mockClear());

  it('prueba, negocio que no existe aquí (aunque el slug sí): no se reporta', async () => {
    await correr(
      cobro(meta({ tenantId: 't-ajeno', slug: PROPIO.slug }), false),
    );
    expect(reportar).not.toHaveBeenCalled();
  });

  it('prueba, sin tenantId y con un slug que no existe: no se reporta', async () => {
    await correr(cobro(meta({ slug: 'no-existe' }), false));
    expect(reportar).not.toHaveBeenCalled();
  });

  it.each([
    [
      'negocio que sí existe',
      { tenantId: PROPIO.id, slug: PROPIO.slug },
      false,
      false,
    ],
    ['sin tenantId, slug que sí existe', { slug: PROPIO.slug }, false, false],
    ['sin tenantId ni slug', {}, false, false],
    [
      'la base falla al buscar el negocio',
      { tenantId: 't-ajeno' },
      false,
      true,
    ],
    ['modo real, negocio que no existe', { tenantId: 't-ajeno' }, true, false],
    ['modo real, negocio que sí existe', { tenantId: PROPIO.id }, true, false],
  ])('se reporta: %s', async (_caso, metadata, livemode, falla) => {
    await correr(cobro(meta(metadata), livemode), falla);
    expect(reportar).toHaveBeenCalledTimes(1);
    expect(reportar.mock.calls[0][1].paso).toBe('cobro_sin_pedido');
  });
});

describe('Cobros ajenos · la respuesta a Stripe no cambia', () => {
  it.each([false, true])(
    'el webhook responde igual (livemode=%s)',
    async (livemode) => {
      jest.spyOn(monitoreo, 'reportar').mockImplementation(() => undefined);
      await expect(
        webhookTienda(cobro(tienda({ tenantId: 't-ajeno' }), livemode)),
      ).resolves.toEqual({ received: true });
    },
  );
});
