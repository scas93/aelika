import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CorreoProvider } from '../notificaciones/providers/correo.provider';
import { reportarAviso } from '../monitoreo/monitoreo';
import { armarCorreoCuenta, type CorreoCuenta } from './plantilla-correo';

/** Envío de los correos de la cuenta de Aelika (remitente «Aelika» sobre RESEND_FROM_ADDRESS). Nunca lanza. */
@Injectable()
export class CorreoCuentaService {
  private readonly logger = new Logger(CorreoCuentaService.name);

  constructor(
    private readonly correo: CorreoProvider,
    private readonly config: ConfigService,
  ) {}

  async enviar(destinatario: string, contenido: CorreoCuenta): Promise<void> {
    // Solo desarrollo sin Resend: el correo (con su código) sale en el log. Exige activarlo a propósito.
    if (
      this.config.get('CORREO_LOG_LOCAL') === 'true' &&
      !this.config.get('RESEND_API_KEY')
    ) {
      this.logger.warn(
        `[CORREO_LOG_LOCAL] ${contenido.asunto}\n${armarCorreoCuenta(contenido).texto}`,
      );
      return;
    }
    const r = await this.correo.enviar(
      destinatario,
      armarCorreoCuenta(contenido),
      { nombreRemitente: 'Aelika' },
    );
    if (!r.exito)
      reportarAviso('No se pudo enviar un correo de cuenta', {
        detalle: { paso: 'correo_cuenta', asunto: contenido.asunto },
      });
  }
}
