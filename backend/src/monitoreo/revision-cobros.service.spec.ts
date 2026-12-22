import * as monitoreo from './monitoreo';
import { RevisionCobrosService } from './revision-cobros.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { StripeService } from '../stripe/stripe.service';

const AHORA = new Date('2026-12-10T18:00:00Z');
const hace = (minutos: number) => Math.floor(AHORA.getTime() / 1000) - minutos * 60;

function cobro(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    status: 'succeeded',
    created: hace(30),
    latest_charge: { created: hace(30) },
    metadata: { orderId: `orden-${id}`, slug: 'mi-negocio' },
    ...extra,
  };
}

function servicio(cobros: unknown[], pedidos: Record<string, string>, intentos: Record<string, string> = {}) {
  const findFirst = jest.fn(({ where }: { where: { stripePaymentIntentId: string } }) => {
    const estadoPago = pedidos[where.stripePaymentIntentId];
    return Promise.resolve(estadoPago ? { id: 'x', estadoPago } : null);
  });
  const intentoFindFirst = jest.fn(({ where }: { where: { stripePaymentIntentId?: string; OR?: { stripePaymentIntentId?: string }[] } }) => {
    const id = where.stripePaymentIntentId ?? where.OR?.[0]?.stripePaymentIntentId ?? '';
    return Promise.resolve(intentos[id] ? { id: 'i', estado: intentos[id] } : null);
  });
  const list = jest.fn(() => ({
    async *[Symbol.asyncIterator]() {
      await Promise.resolve();
      yield* cobros;
    },
  }));
  return new RevisionCobrosService(
    { order: { findFirst }, intentoPagoPaquete: { findFirst: intentoFindFirst } } as unknown as PrismaService,
    { client: { paymentIntents: { list } } } as unknown as StripeService,
  );
}

describe('RevisionCobrosService', () => {
  const reportar = jest.spyOn(monitoreo, 'reportar').mockImplementation(() => undefined);
  beforeEach(() => reportar.mockClear());

  it('reporta cobros cuyo pedido no quedó pagado o no existe', async () => {
    const r = await servicio([cobro('a'), cobro('b'), cobro('c')], { a: 'PENDIENTE', c: 'PAGADO' }).revisar(AHORA);
    expect(r).toEqual({ revisados: 3, sinConfirmar: 2 });
    expect(reportar.mock.calls.map(([, ctx]) => ctx.pedidoId)).toEqual(['orden-a', 'orden-b']);
  });

  it('ignora reembolsados, cobros no exitosos, ajenos a la tienda y recién hechos', async () => {
    const r = await servicio(
      [
        cobro('a'),
        cobro('b', { status: 'requires_payment_method' }),
        cobro('c', { metadata: {} }),
        cobro('d', { latest_charge: { created: hace(1) } }),
      ],
      { a: 'REEMBOLSADO' },
    ).revisar(AHORA);
    expect(r.sinConfirmar).toBe(0);
    expect(reportar).not.toHaveBeenCalled();
  });

  describe('cobros de gimnasio', () => {
    const gim = (id: string, extra: Record<string, unknown> = {}) =>
      cobro(id, { metadata: { aelikaTipo: 'GIMNASIO_PAQUETE', intentoId: `i-${id}`, slug: 'gym' }, ...extra });

    it('un cobro con intento pagado o reembolsado no alerta', async () => {
      const r = await servicio([gim('a'), gim('b')], {}, { a: 'PAGADO', b: 'REEMBOLSADO' }).revisar(AHORA);
      expect(r).toEqual({ revisados: 2, sinConfirmar: 0 });
      expect(reportar).not.toHaveBeenCalled();
    });

    it('un cobro sin intento o con el intento sin resolver sí alerta, una vez cada uno', async () => {
      const r = await servicio([gim('a'), gim('b'), gim('c')], {}, { a: 'PENDIENTE', c: 'PAGADO' }).revisar(AHORA);
      expect(r).toEqual({ revisados: 3, sinConfirmar: 2 });
      expect(reportar.mock.calls.map(([, ctx]) => ctx.clave)).toEqual(['a', 'b']);
    });

    it('ignora los no exitosos y los recién hechos, y no los confunde con pedidos', async () => {
      const r = await servicio(
        [gim('a', { status: 'requires_payment_method' }), gim('b', { latest_charge: { created: hace(1) } })],
        {},
      ).revisar(AHORA);
      expect(r.sinConfirmar).toBe(0);
      expect(reportar).not.toHaveBeenCalled();
    });
  });
});
