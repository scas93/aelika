import { Module } from '@nestjs/common';
import { StripeModule } from '../stripe/stripe.module';
import { RevisionCobrosCronService } from './revision-cobros-cron.service';
import { RevisionCobrosService } from './revision-cobros.service';

// El @Cron usa el ScheduleModule que ya registra NotificacionesReglasModule.
@Module({
  imports: [StripeModule],
  providers: [RevisionCobrosService, RevisionCobrosCronService],
})
export class MonitoreoModule {}
