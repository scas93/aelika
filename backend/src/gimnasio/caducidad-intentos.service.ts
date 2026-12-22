import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { mensajeSeguro } from '../monitoreo/limpiar';
import { PagosGimnasioService } from './pagos-gimnasio.service';
import { ReembolsosGimnasioService } from './reembolsos-gimnasio.service';

// Va aparte del servicio para que quien solo necesita cobrar (el webhook, sus pruebas unitarias) no cargue @nestjs/schedule.
/** Corre `caducar` cada 10 minutos (y al arrancar). Solo guarda lo que ya era cierto: la caducidad no depende de que corra. */
@Injectable()
export class CaducidadIntentosService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CaducidadIntentosService.name);

  constructor(
    private readonly pagos: PagosGimnasioService,
    private readonly reembolsos: ReembolsosGimnasioService,
  ) {}

  onApplicationBootstrap() {
    void this.correr();
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async cadaRato() {
    await this.correr();
  }

  async correr() {
    try {
      const r = await this.pagos.caducar();
      if (r.cancelados > 0)
        this.logger.log(`Intentos de pago caducados: ${r.cancelados}`);
    } catch (error) {
      this.logger.error(
        `Caducar intentos de pago falló: ${mensajeSeguro(error)}`,
      );
    }
    try {
      const r = await this.reembolsos.resolverPendientes();
      if (r.resueltos > 0)
        this.logger.log(`Reembolsos confirmados: ${r.resueltos}`);
    } catch (error) {
      this.logger.error(`Revisar reembolsos falló: ${mensajeSeguro(error)}`);
    }
  }
}
