import { BadRequestException } from '@nestjs/common';
import * as monitoreo from '../monitoreo/monitoreo';
import { StripeWebhookController } from './stripe-webhook.controller';

const req = { rawBody: Buffer.from('{}') } as never;
const evento = {
  type: 'payment_intent.succeeded',
  data: { object: { id: 'pi_1', metadata: { orderId: 'orden-1', slug: 'mi-negocio' } } },
};

function controlador(opciones: { clasico: () => unknown; updateMany?: () => unknown }) {
  const stripe = {
    client: {
      webhooks: { constructEventAsync: jest.fn(() => new Promise((ok) => ok(opciones.clasico()))) },
      parseEventNotificationAsync: jest.fn(() => Promise.reject(new Error('no es un evento v2'))),
    },
  };
  const prisma = { order: { updateMany: jest.fn(() => new Promise((ok) => ok(opciones.updateMany?.()))) } };
  return new StripeWebhookController(
    { getOrThrow: () => 'whsec_x' } as never,
    prisma as never,
    stripe as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

describe('StripeWebhookController · firma vs. procesamiento', () => {
  const reportar = jest.spyOn(monitoreo, 'reportar').mockImplementation(() => undefined);
  beforeEach(() => reportar.mockClear());

  it('firma inválida: 400 y se reporta como firma', async () => {
    const c = controlador({
      clasico: () => {
        throw new Error('bad signature');
      },
    });
    await expect(c.handleStripeWebhook(req, 'firma')).rejects.toThrow(BadRequestException);
    expect(reportar.mock.calls[0][1]).toMatchObject({ paso: 'webhook_stripe', clave: 'firma' });
  });

  it('evento auténtico que falla al procesarse: propaga el error real (500), no «firma inválida»', async () => {
    const c = controlador({
      clasico: () => evento,
      updateMany: () => {
        throw new Error('base de datos caída');
      },
    });
    await expect(c.handleStripeWebhook(req, 'firma')).rejects.toThrow('base de datos caída');
    expect(reportar.mock.calls[0][1]).toMatchObject({
      paso: 'webhook_stripe',
      pedidoId: 'orden-1',
      negocio: 'mi-negocio',
    });
  });
});
