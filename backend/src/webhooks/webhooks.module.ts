import { Module } from '@nestjs/common';
import { StripeWebhookController } from './stripe-webhook.controller';
import { StripeModule } from '../stripe/stripe.module';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { PublicModule } from '../public/public.module';
import { PagosGimnasioModule } from '../gimnasio/pagos-gimnasio.module';

@Module({
  imports: [StripeModule, NotificacionesModule, PublicModule, PagosGimnasioModule],
  controllers: [StripeWebhookController],
})
export class WebhooksModule {}
