import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import * as Sentry from '@sentry/node';
import { mensajeSeguro } from './limpiar';
import { monitoreoActivo, reportar } from './monitoreo';
import { RevisionCobrosService } from './revision-cobros.service';

export const MONITOR_REVISION_COBROS = 'revision-cobros-stripe';
const CADA_10_MINUTOS = '*/10 * * * *';

/**
 * Corre la revisión de cobros cada 10 minutos y avisa a Sentry que corrió (monitor de tareas): si deja de reportarse,
 * Sentry abre una incidencia. Sin Sentry configurado no hace nada (no habría a quién avisar).
 */
@Injectable()
export class RevisionCobrosCronService {
  private readonly logger = new Logger(RevisionCobrosCronService.name);

  constructor(private readonly revision: RevisionCobrosService) {}

  @Cron(CADA_10_MINUTOS)
  async cadaDiezMinutos() {
    if (!monitoreoActivo()) return;
    try {
      const r = await this.revision.revisar();
      this.registrar('ok');
      this.logger.log(`Revisión de cobros: ${r.revisados} cobro(s) revisado(s), ${r.sinConfirmar} sin confirmar`);
    } catch (error) {
      this.registrar('error');
      this.logger.error(`La revisión de cobros falló: ${mensajeSeguro(error)}`);
      reportar(error, { paso: 'cobro_sin_pedido', clave: 'revision fallida' });
    }
  }

  private registrar(status: 'ok' | 'error') {
    try {
      Sentry.captureCheckIn(
        { monitorSlug: MONITOR_REVISION_COBROS, status },
        { schedule: { type: 'crontab', value: CADA_10_MINUTOS }, checkinMargin: 5, maxRuntime: 5 },
      );
    } catch (error) {
      this.logger.warn(`No se pudo reportar la revisión a Sentry: ${mensajeSeguro(error)}`);
    }
  }
}
