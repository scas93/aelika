import { ConfigService } from '@nestjs/config';

/** Las tres variables del bot de avisos. Sin alguna (p. ej. en local) no se ofrece conectar Telegram. */
export const telegramDisponible = (config: ConfigService) =>
  [
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_BOT_USERNAME',
    'TELEGRAM_WEBHOOK_SECRET',
  ].every((v) => Boolean(config.get<string>(v)?.trim()));
