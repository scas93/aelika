import {
  NotificacionCanalTipo,
  TipoStorefront,
} from '../../generated/prisma/enums';

/**
 * Cómo se entera el negocio de un pedido nuevo (solo menudeo B2C). Un canal «avisa» únicamente si las tres cosas se cumplen:
 * el canal está activo, el evento «Pedido recibido» (audiencia NEGOCIO) está activo en él, y el canal tiene lo necesario para
 * enviar. Esta es la única definición: la usan el paso 7 del alta, Ajustes → Notificaciones y la alerta del panel.
 */
export const MSG_SIN_CANAL_DE_AVISO =
  'Elige al menos un aviso: deja el correo encendido o conecta Telegram.';
export const MSG_CORREO_AVISOS_INVALIDO =
  'Escribe un correo válido, por ejemplo nombre@correo.com.';
export const CODIGO_SIN_CANAL = 'SIN_CANAL_DE_AVISO';
export const CODIGO_CORREO_INVALIDO = 'CORREO_AVISOS_INVALIDO';

export const aplicaAvisoPedidoNuevo = (tipo: TipoStorefront) =>
  tipo === TipoStorefront.RETAIL_B2C;

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export interface CanalGuardado {
  tipo: NotificacionCanalTipo;
  activo: boolean;
  conectado: boolean;
  config: unknown;
}

/** ¿El canal tiene lo necesario para enviar? (Sin contar si el evento está activo.) */
export function canalPuedeEnviar(canal: CanalGuardado): boolean {
  const config = (canal.config ?? {}) as Record<string, unknown>;
  if (canal.tipo === NotificacionCanalTipo.TELEGRAM)
    return canal.conectado && texto(config.chatId) !== '';
  if (canal.tipo === NotificacionCanalTipo.CORREO)
    // Sin nombre de remitente el proveedor de correo rechaza el envío.
    return (
      texto(config.correoDestino) !== '' && texto(config.nombreRemitente) !== ''
    );
  return false;
}

/** El nombre del negocio como remitente, sin los caracteres que romperían la dirección «Nombre <correo>». */
export function remitenteSeguro(nombreNegocio: string): string {
  return (
    nombreNegocio
      .replace(/[<>()[\]"\\,;:@\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Aelika'
  );
}
