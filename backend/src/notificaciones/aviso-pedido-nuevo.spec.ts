import type { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import type { PrismaService } from '../prisma/prisma.service';
import { canalPuedeEnviar } from './aviso-pedido-nuevo';
import { CorreoProvider } from './providers/correo.provider';
import { TelegramProvider } from './providers/telegram.provider';
import type { NotificacionProvidersRegistry } from './providers/notificacion-providers.registry';
import type { NotificacionJobData } from './queue/notificacion-job.type';
import { NotificacionesProcessor } from './queue/notificaciones.processor';

const resend = jest.fn().mockResolvedValue({ error: null });
jest.mock('resend', () => ({
  Resend: class {
    emails = { send: (...a: unknown[]) => resend(...a) as unknown };
  },
}));

/** La alerta debe contar un canal exactamente cuando el envío real lo usa. */
describe('«Cuenta para la alerta» = «el envío lo usa»', () => {
  const config = { get: () => 'x' } as unknown as ConfigService;
  const proveedores = {
    TELEGRAM: new TelegramProvider(config),
    CORREO: new CorreoProvider(config),
  };
  let telegram: jest.SpyInstance;

  beforeAll(() => {
    telegram = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{"ok":true}'));
  });
  afterAll(() => telegram.mockRestore());

  async function seEnvia(tipo: 'TELEGRAM' | 'CORREO', datos: object) {
    telegram.mockClear();
    resend.mockClear();
    const procesador = new NotificacionesProcessor(
      {
        notificacionEventoConfig: {
          findMany: () =>
            Promise.resolve([
              { audiencia: 'NEGOCIO', canalConfig: { tipo, config: datos } },
            ]),
        },
      } as unknown as PrismaService,
      {
        get: (t: 'TELEGRAM' | 'CORREO') => proveedores[t],
      } as unknown as NotificacionProvidersRegistry,
    );
    await procesador
      .process({
        id: 'j',
        data: {
          tenantId: 't',
          evento: 'PEDIDO_RECIBIDO',
          mensaje: { asunto: 'a', texto: 'b' },
        },
      } as Job<NotificacionJobData>)
      .catch(() => undefined);
    return telegram.mock.calls.length + resend.mock.calls.length > 0;
  }

  const valores = [undefined, '', ' ', 'dato', 7];
  const casos = [
    ...valores.map((chatId) => ['TELEGRAM', { chatId }] as const),
    ...valores.flatMap((correoDestino) =>
      valores.map(
        (nombreRemitente) =>
          ['CORREO', { correoDestino, nombreRemitente }] as const,
      ),
    ),
  ];

  it.each(casos)('%s %j', async (tipo, datos) => {
    expect(canalPuedeEnviar({ tipo, config: datos })).toBe(
      await seEnvia(tipo, datos),
    );
  });
});
