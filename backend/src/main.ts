import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { iniciarMonitoreo } from './monitoreo/monitoreo';
import { MonitoreoExceptionFilter } from './monitoreo/monitoreo.filter';
import { corsOrigins } from './common/cors';

async function bootstrap() {
  // rawBody: true preserves the unparsed request body as req.rawBody on
  // every request (needed by POST /webhooks/stripe to verify Stripe's
  // signature) without disabling the global JSON body-parser for the rest
  // of the app — see StripeWebhookController.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  // Después de create(): ConfigModule ya cargó el .env.
  iniciarMonitoreo();
  app.useGlobalFilters(new MonitoreoExceptionFilter(app.getHttpAdapter()));
  app.enableCors({ origin: corsOrigins(), credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(process.env.PORT ?? 3001);
}
bootstrap();
