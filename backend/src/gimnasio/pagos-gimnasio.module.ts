import { Module } from '@nestjs/common';
import { CorreoCuentaService } from '../correos/correo-cuenta.service';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { StripeModule } from '../stripe/stripe.module';
import { CaducidadIntentosService } from './caducidad-intentos.service';
import { PagosGimnasioService } from './pagos-gimnasio.service';
import { ReembolsosGimnasioService } from './reembolsos-gimnasio.service';

/** Cobro con tarjeta de los paquetes del gimnasio. Lo comparten la tienda, el panel y el webhook de Stripe. */
@Module({
  imports: [StripeModule, NotificacionesModule],
  providers: [
    PagosGimnasioService,
    ReembolsosGimnasioService,
    CaducidadIntentosService,
    CorreoCuentaService,
  ],
  exports: [PagosGimnasioService, ReembolsosGimnasioService],
})
export class PagosGimnasioModule {}
