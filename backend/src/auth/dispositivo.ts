import { createHmac, randomUUID, timingSafeEqual } from 'crypto';

/**
 * Credencial de «este dispositivo ya entró a esta cuenta». La da el login correcto y el panel la devuelve en el siguiente. Va
 * firmada y atada al correo: nadie puede inventar una sin conocer la contraseña. No da acceso a nada; solo hace que ese
 * dispositivo tenga su propio contador de intentos, para que quien falle a propósito con el correo de otro no lo deje fuera.
 */
const DIAS = 365;

const firmar = (secreto: string, email: string, id: string, vence: number) =>
  createHmac('sha256', secreto)
    .update(`dispositivo:${email}:${id}:${vence}`)
    .digest('base64url');

/** `id` = el de la credencial anterior de este dispositivo, si la traía: así conserva su contador. */
export function emitirDispositivo(
  secreto: string,
  email: string,
  id: string = randomUUID(),
  ahora = Date.now(),
): string {
  const vence = Math.floor(ahora / 1000) + DIAS * 24 * 60 * 60;
  return `v1.${id}.${vence}.${firmar(secreto, email, id, vence)}`;
}

/** El id del dispositivo, o null si la credencial falta, es de otro correo, venció o está alterada. */
export function leerDispositivo(
  secreto: string,
  email: string,
  credencial: string | undefined,
  ahora = Date.now(),
): string | null {
  const [version, id, vence, firma, ...resto] = (credencial ?? '').split('.');
  if (version !== 'v1' || !id || !firma || resto.length > 0) return null;
  if (!(Number(vence) * 1000 > ahora)) return null;
  const esperada = Buffer.from(firmar(secreto, email, id, Number(vence)));
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length &&
    timingSafeEqual(esperada, recibida)
    ? id
    : null;
}
