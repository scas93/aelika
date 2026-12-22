import { R2StorageService } from '../../src/common/r2-storage.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import Stripe from 'stripe';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { StripeService } from '../../src/stripe/stripe.service';
import { NOTIFICACIONES_QUEUE } from '../../src/notificaciones/queue/notificaciones-queue.constants';
import { NotificacionesProcessor } from '../../src/notificaciones/queue/notificaciones.processor';
import { ReglaEventoPedidoService } from '../../src/notificaciones-reglas/regla-evento-pedido.service';
import { TelegramTokenService } from '../../src/notificaciones/telegram/telegram-token.service';
import { ReglaEnvioService } from '../../src/notificaciones-reglas/regla-envio.service';
import { WalletPassService } from '../../src/lealtad/wallet-pass.service';
import { ReglaBarridoService } from '../../src/notificaciones-reglas/regla-barrido.service';
import { ResumenSemanalCronService } from '../../src/resumen-semanal/resumen-semanal-cron.service';
import { CierreListasService } from '../../src/gimnasio/cierre-listas.service';
import { CaducidadIntentosService } from '../../src/gimnasio/caducidad-intentos.service';
import { RevisionCobrosCronService } from '../../src/monitoreo/revision-cobros-cron.service';
import { CorreoProvider } from '../../src/notificaciones/providers/correo.provider';
import {
  CODIGOS_STORE,
  MemoriaCodigosStore,
} from '../../src/portal/codigos-store';
import { EnviarCodigoAccesoService } from '../../src/portal/enviar-codigo-acceso.service';
import { AvisoWebhookClient } from '../../src/notificaciones/avisos-internos/aviso-webhook.client';
import { AvisoPedidoModificadoService } from '../../src/notificaciones/avisos-internos/aviso-pedido-modificado.service';

export const WEBHOOK_SECRET_V1 = 'whsec_char_v1';

/**
 * Servicios externos sustituidos. Lo que se verifica es QUÉ se les envía:
 *  - queueAdd: cola BullMQ de notificaciones (Telegram/correo se despachan
 *    desde el processor, que aquí no corre). Recibe (nombreJob, data).
 *  - stripe.*: el cliente Stripe es el real (para que la verificación de
 *    firma del webhook sea la ruta real) pero paymentIntents.create/retrieve/cancel
 *    y refunds.create son mocks — nada sale a la red. (Parte B1) Los PaymentIntent
 *    viven en `piStore` (id → objeto) y `create` respeta la llave de idempotencia
 *    (`{ idempotencyKey }`): la misma llave devuelve el MISMO PaymentIntent, como
 *    Stripe. Un test puede forzar `status`/`amount`/`transfer_data` en el store.
 *  - dispararSeguro: Reglas EVENTO_PEDIDO (Botpress nunca se contacta). Solo en el modo
 *    por defecto; con `reglasReales` el ReglaEventoPedidoService es el REAL.
 *  - reglaEnvio: frontera con Botpress (ReglaEnvioService.enviar) — siempre sustituida.
 *    Recibe (tenant, cliente, regla, contexto?).
 *  - walletCrearPase / walletActualizarPase: WalletWallet API (Lealtad) — siempre sustituida.
 *  - codigos: almacén de códigos y contadores del acceso al portal (Fase 4) en memoria (sin Redis); `codigos.caido = true`
 *    simula Redis caído. enviarCodigoAcceso: envío del código por WhatsApp (Botpress nunca se contacta); recibe los datos
 *    del envío ({ telefono, codigo, plantillaNombre, ... }).
 *  - correoEnviarConAdjuntos / correoEnviar: Resend (CorreoProvider) — nunca se contacta. El resumen semanal llama a
 *    `enviarConAdjuntos({ destinatarios, nombreRemitente, mensaje, adjuntos })`; por defecto resuelve `{ exito: true }`.
 *  - r2Subir / r2Borrar: Cloudflare R2 (fotos y logos) — nunca se contacta. r2Subir devuelve una URL falsa con la misma llave.
 *  - avisoWebhook: el POST del aviso interno (Cambio C) a Botpress; recibe `{ url, secreto, cuerpo }`. Por defecto resuelve 2xx.
 *    Los avisos corren en segundo plano: `esperarAvisos()` los espera (la suite lo llama antes de cada TRUNCATE).
 */
export interface Fakes {
  queueAdd: jest.Mock;
  paymentIntentsCreate: jest.Mock;
  paymentIntentsRetrieve: jest.Mock;
  paymentIntentsCancel: jest.Mock;
  /** PaymentIntent falsos por id (Parte B1). */
  piStore: Map<string, any>;
  refundsCreate: jest.Mock;
  dispararSeguro: jest.Mock;
  reglaEnvio: jest.Mock;
  walletCrearPase: jest.Mock;
  walletActualizarPase: jest.Mock;
  codigos: MemoriaCodigosStore;
  enviarCodigoAcceso: jest.Mock;
  avisoWebhook: jest.Mock;
  correoEnviar: jest.Mock;
  correoEnviarConAdjuntos: jest.Mock;
  r2Subir: jest.Mock;
  r2Borrar: jest.Mock;
  reset(): void;
}

export interface Harness {
  app: INestApplication;
  prisma: PrismaService;
  jwt: JwtService;
  stripe: Stripe;
  fakes: Fakes;
  /** Espera los avisos internos en segundo plano (Cambio C). */
  esperarAvisos(): Promise<void>;
  close(): Promise<void>;
}

// Solo se falsea Date: setTimeout/setImmediate/nextTick/etc. siguen reales
// para no congelar timeouts del driver de Postgres ni las esperas del test.
const TODO_MENOS_DATE = [
  'nextTick',
  'setImmediate',
  'clearImmediate',
  'setInterval',
  'clearInterval',
  'setTimeout',
  'clearTimeout',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'performance',
  'hrtime',
] as const;

export function freezeClock(iso: string) {
  jest.useFakeTimers({ now: new Date(iso), doNotFake: [...TODO_MENOS_DATE] });
}

export function restoreClock() {
  jest.useRealTimers();
}

export async function createHarness(
  opts: { reglasReales?: boolean } = {},
): Promise<Harness> {
  const stripe = new Stripe('sk_test_characterization');
  const paymentIntentsCreate = jest.fn();
  const paymentIntentsRetrieve = jest.fn();
  const paymentIntentsCancel = jest.fn();
  const piStore = new Map<string, any>();
  const refundsCreate = jest.fn();
  (stripe.paymentIntents as any).create = paymentIntentsCreate;
  (stripe.paymentIntents as any).retrieve = paymentIntentsRetrieve;
  (stripe.paymentIntents as any).cancel = paymentIntentsCancel;
  (stripe.refunds as any).create = refundsCreate;

  const queueAdd = jest.fn().mockResolvedValue(undefined);
  const dispararSeguro = jest.fn().mockResolvedValue(undefined);
  const reglaEnvio = jest.fn();
  const walletCrearPase = jest.fn();
  const walletActualizarPase = jest.fn();
  const codigos = new MemoriaCodigosStore();
  const enviarCodigoAcceso = jest.fn();
  const avisoWebhook = jest.fn();
  const correoEnviar = jest.fn();
  const correoEnviarConAdjuntos = jest.fn();
  const r2Subir = jest.fn();
  const r2Borrar = jest.fn();

  const fakes: Fakes = {
    queueAdd,
    paymentIntentsCreate,
    paymentIntentsRetrieve,
    paymentIntentsCancel,
    piStore,
    refundsCreate,
    dispararSeguro,
    reglaEnvio,
    walletCrearPase,
    walletActualizarPase,
    codigos,
    enviarCodigoAcceso,
    avisoWebhook,
    correoEnviar,
    correoEnviarConAdjuntos,
    r2Subir,
    r2Borrar,
    reset() {
      r2Subir.mockReset().mockImplementation(async (llave: string) => `https://r2.test/${llave}`);
      r2Borrar.mockReset().mockResolvedValue(undefined);
      avisoWebhook.mockReset().mockResolvedValue({ ok: true, status: 200 });
      correoEnviar.mockReset().mockResolvedValue({ exito: true });
      correoEnviarConAdjuntos.mockReset().mockResolvedValue({ exito: true });
      codigos.reset();
      enviarCodigoAcceso
        .mockReset()
        .mockResolvedValue({
          enviado: true,
          correlacionId: 'envio-codigo-char',
        });
      queueAdd.mockReset().mockResolvedValue(undefined);
      dispararSeguro.mockReset().mockResolvedValue(undefined);
      let n = 0;
      piStore.clear();
      const porLlave = new Map<string, string>();
      paymentIntentsCreate
        .mockReset()
        .mockImplementation(
          async (params: any, opts?: { idempotencyKey?: string }) => {
            const llave = opts?.idempotencyKey;
            if (llave && porLlave.has(llave))
              return piStore.get(porLlave.get(llave)!);
            n += 1;
            const pi = {
              id: `pi_char_${n}`,
              client_secret: `pi_char_${n}_secret_x`,
              status: 'requires_payment_method',
              amount: params?.amount,
              transfer_data: params?.transfer_data,
            };
            piStore.set(pi.id, pi);
            if (llave) porLlave.set(llave, pi.id);
            return pi;
          },
        );
      paymentIntentsRetrieve
        .mockReset()
        .mockImplementation(async (id: string) => {
          const pi = piStore.get(id);
          if (!pi)
            throw Object.assign(new Error(`No such payment_intent: ${id}`), {
              code: 'resource_missing',
            });
          return pi;
        });
      paymentIntentsCancel
        .mockReset()
        .mockImplementation(async (id: string) => {
          const pi = piStore.get(id);
          if (!pi)
            throw Object.assign(new Error(`No such payment_intent: ${id}`), {
              code: 'resource_missing',
            });
          if (pi.status === 'succeeded' || pi.status === 'canceled') {
            throw Object.assign(
              new Error(`cannot cancel a ${pi.status} payment_intent`),
              { code: 'payment_intent_unexpected_state' },
            );
          }
          pi.status = 'canceled';
          return pi;
        });
      refundsCreate.mockReset().mockResolvedValue({ id: 're_char_1' });
      reglaEnvio.mockReset().mockResolvedValue({ id: 'envio-char' });
      let w = 0;
      walletCrearPase.mockReset().mockImplementation(async () => {
        w += 1;
        return {
          serialNumber: `serial-char-${w}`,
          googleSaveUrl: `https://wallet.test/google/${w}`,
          applePass: `apple-pass-${w}`,
          shareUrl: `https://wallet.test/share/${w}`,
        };
      });
      walletActualizarPase.mockReset().mockResolvedValue(null);
    },
  };
  fakes.reset();

  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getQueueToken(NOTIFICACIONES_QUEUE))
    .useValue({ add: queueAdd })
    .overrideProvider(NotificacionesProcessor)
    .useValue({})
    .overrideProvider(StripeService)
    .useValue({ client: stripe })
    // Abre su propio cliente ioredis (REDIS_URL): se sustituye para que ningún
    // test toque Redis ni deje reintentos de conexión vivos.
    .overrideProvider(TelegramTokenService)
    .useValue({})
    .overrideProvider(ReglaEnvioService)
    .useValue({ enviar: reglaEnvio })
    .overrideProvider(WalletPassService)
    .useValue({
      crearPase: walletCrearPase,
      actualizarPase: walletActualizarPase,
    })
    .overrideProvider(ReglaBarridoService)
    .useValue({})
    // El disparador (@Cron + arranque) del resumen semanal no corre solo en la suite; las pruebas llaman al barrido a mano.
    .overrideProvider(ResumenSemanalCronService)
    .useValue({})
    // Tareas de fondo apagadas: el cron de revisión de cobros no corre solo, y el cierre automático de listas no corre al
    // arrancar la app ni cada hora (en la suite chocaba con el borrado de la base: deadlock 40P01). El cierre se sustituye
    // por un objeto que SOLO expone `cerrarVencidas` (instancia real, sin ganchos de arranque ni @Cron): las pruebas de
    // `gimnasio-lista` lo llaman a mano. La revisión de cobros tiene su prueba directa en src/monitoreo/revision-cobros.service.spec.ts.
    .overrideProvider(RevisionCobrosCronService)
    .useValue({})
    .overrideProvider(CierreListasService)
    .useFactory({
      factory: (prisma: PrismaService) => {
        const real = new CierreListasService(prisma);
        return { cerrarVencidas: (ahora?: Date) => real.cerrarVencidas(ahora) };
      },
      inject: [PrismaService],
    })
    // Caducar intentos de pago sin pagar: sin gancho de arranque ni @Cron; las pruebas llaman `PagosGimnasioService.caducar` a mano.
    .overrideProvider(CaducidadIntentosService)
    .useValue({})
    // Resend nunca se contacta: el correo del resumen semanal va a este fake (recibe el objeto de `enviarConAdjuntos`).
    .overrideProvider(CorreoProvider)
    .useValue({
      enviar: correoEnviar,
      enviarConAdjuntos: correoEnviarConAdjuntos,
    })
    .overrideProvider(R2StorageService)
    .useValue({ upload: r2Subir, eliminar: r2Borrar })
    .overrideProvider(CODIGOS_STORE)
    .useValue(codigos)
    .overrideProvider(EnviarCodigoAccesoService)
    .useValue({ enviar: enviarCodigoAcceso })
    .overrideProvider(AvisoWebhookClient)
    .useValue({ post: avisoWebhook });
  if (!opts.reglasReales) {
    builder = builder
      .overrideProvider(ReglaEventoPedidoService)
      .useValue({ dispararSeguro });
  }
  const moduleRef = await builder.compile();

  // Igual que main.ts: rawBody para verificar la firma de Stripe + el mismo
  // ValidationPipe global (whitelist descarta precios que mande el cliente).
  const app = moduleRef.createNestApplication({ rawBody: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // Escucha UNA vez, explícitamente en 127.0.0.1 (puerto efímero). Si no, supertest hace `listen(0)` por cada
  // petición: Node enlaza en `::` (doble pila) y, en macOS, un proceso ajeno que ya tenga 127.0.0.1:<mismo puerto>
  // (aquí: los reenvíos SSH de Lima/Docker, que devuelven un banner "SSH-2.0-OpenSSH…") gana las conexiones a
  // 127.0.0.1 → el cliente HTTP falla con "Parse Error: Expected HTTP/, RTSP/ or ICE/". Fallaba ~1 de cada
  // 6000 peticiones (≈1 de cada 6 corridas completas), en tests distintos cada vez. Con un enlace exacto a
  // 127.0.0.1 el sistema nunca entrega un puerto que otro proceso tenga ahí, y supertest reutiliza este servidor.
  await app.listen(0, '127.0.0.1');

  return {
    app,
    prisma: app.get(PrismaService),
    jwt: app.get(JwtService),
    stripe,
    fakes,
    esperarAvisos: () =>
      app.get(AvisoPedidoModificadoService).esperarPendientes(),
    close: async () => {
      await app.get(AvisoPedidoModificadoService).esperarPendientes();
      await app.close();
    },
  };
}

/**
 * Espera determinística (sin sleep): cede el event loop hasta que el mock
 * haya recibido `veces` llamadas. Para lo fire-and-forget (`void ...`) que
 * termina después de la respuesta HTTP.
 */
export async function waitForCalls(
  mock: jest.Mock,
  veces = 1,
  timeoutMs = 5000,
) {
  const inicio = process.hrtime.bigint();
  while (mock.mock.calls.length < veces) {
    if (Number(process.hrtime.bigint() - inicio) / 1e6 > timeoutMs) {
      throw new Error(
        `waitForCalls: se esperaban ${veces} llamada(s), hubo ${mock.mock.calls.length}`,
      );
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
