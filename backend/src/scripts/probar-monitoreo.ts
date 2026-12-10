/**
 * Provoca errores de prueba para verificar Sentry. Se ejecuta DENTRO del contenedor (railway ssh): no hay ningún
 * endpoint que lo dispare desde internet. No lee ni escribe la base de datos y no envía ningún mensaje real.
 *
 *   node dist/src/scripts/probar-monitoreo.js api
 *   node dist/src/scripts/probar-monitoreo.js aviso
 */
import * as Sentry from '@sentry/node';
import type { Job } from 'bullmq';
import { iniciarMonitoreo, reportar } from '../monitoreo/monitoreo';
import { NotificacionesProcessor } from '../notificaciones/queue/notificaciones.processor';
import type { NotificacionJobData } from '../notificaciones/queue/notificacion-job.type';
import type { NotificacionProvidersRegistry } from '../notificaciones/providers/notificacion-providers.registry';
import type { PrismaService } from '../prisma/prisma.service';

/** Corre el procesador real de avisos con un canal falso que siempre falla. */
async function avisoFallido() {
  const prisma = {
    notificacionEventoConfig: {
      findMany: () =>
        Promise.resolve([{ audiencia: 'NEGOCIO', canalConfig: { tipo: 'TELEGRAM', config: { chatId: 'prueba' } } }]),
    },
  } as unknown as PrismaService;
  const providers = {
    get: () => ({ enviar: () => Promise.resolve({ exito: false, error: 'Fallo de prueba para verificar el monitoreo' }) }),
  } as unknown as NotificacionProvidersRegistry;
  const job = {
    id: 'prueba',
    data: { tenantId: 'negocio-de-prueba', evento: 'PEDIDO_RECIBIDO', mensaje: { texto: 'prueba' } },
  } as unknown as Job<NotificacionJobData>;
  await new NotificacionesProcessor(prisma, providers).process(job).catch(() => undefined);
}

async function main() {
  const tipo = process.argv[2];
  if (tipo !== 'api' && tipo !== 'aviso') {
    console.error('Uso: probar-monitoreo <api|aviso>');
    process.exit(1);
  }
  if (!iniciarMonitoreo()) {
    console.error('Sentry no está configurado: falta SENTRY_DSN');
    process.exit(1);
  }
  if (tipo === 'api') {
    reportar(new Error('Error de prueba de la API (cliente@ejemplo.com, 55 1234 5678 deben salir ocultos)'), {
      paso: 'api',
      negocio: 'negocio-de-prueba',
      pedidoId: 'pedido-de-prueba',
    });
  } else {
    await avisoFallido();
  }
  const enviado = await Sentry.flush(5000);
  console.log(enviado ? 'Enviado a Sentry' : 'No se pudo confirmar el envío');
  process.exit(enviado ? 0 : 1);
}

void main();
