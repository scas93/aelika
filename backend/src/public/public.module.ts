import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';
import { StripeModule } from '../stripe/stripe.module';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { ClientesModule } from '../clientes/clientes.module';
import { NotificacionesReglasModule } from '../notificaciones-reglas/notificaciones-reglas.module';

@Module({
  imports: [StripeModule, NotificacionesModule, ClientesModule, NotificacionesReglasModule],
  controllers: [PublicController],
  providers: [PublicService],
  exports: [PublicService],
})
export class PublicModule {}
