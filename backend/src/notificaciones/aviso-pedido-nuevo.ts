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
export const CODIGO_CANAL_BLOQUEADO = 'CANAL_DE_AVISO_BLOQUEADO';
export const MSG_CANAL_BLOQUEADO = {
  [NotificacionCanalTipo.CORREO]:
    'Tu canal de correo está apagado o incompleto. Guardar tus avisos no lo enciende, para no cambiar los correos a tus clientes.',
  [NotificacionCanalTipo.TELEGRAM]:
    'Tu canal de Telegram está apagado. Guardar tus avisos no lo enciende, para no cambiar tus otros avisos.',
} as const;

export const aplicaAvisoPedidoNuevo = (tipo: TipoStorefront) =>
  tipo === TipoStorefront.RETAIL_B2C;

// Sin recortar espacios a propósito: el envío tampoco lo hace.
const hay = (v: unknown) => typeof v === 'string' && v !== '';

export interface CanalGuardado {
  tipo: NotificacionCanalTipo;
  config: unknown;
}

/**
 * ¿El envío usaría este canal para avisar al negocio? (Sin contar si está activo ni el evento.) Es el mismo criterio que
 * NotificacionesProcessor y los proveedores: Telegram, con `chatId` (la marca `conectado` no influye al enviar); correo, con
 * destinatario y nombre de remitente. `aviso-pedido-nuevo.spec.ts` lo compara contra el envío real.
 */
export function canalPuedeEnviar(canal: CanalGuardado): boolean {
  const config = (canal.config ?? {}) as Record<string, unknown>;
  if (canal.tipo === NotificacionCanalTipo.TELEGRAM) return hay(config.chatId);
  if (canal.tipo === NotificacionCanalTipo.CORREO)
    return hay(config.correoDestino) && hay(config.nombreRemitente);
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
