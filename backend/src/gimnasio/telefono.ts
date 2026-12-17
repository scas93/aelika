import { BadRequestException } from '@nestjs/common';

export const MSG_TELEFONO =
  'Escribe un teléfono mexicano de 10 dígitos. Puedes usar espacios, guiones, paréntesis y el prefijo +52 o 52.';

/**
 * Validador de teléfonos del gimnasio (propio: la normalización que usan los demás negocios, `normalizarTelefono`, no se toca).
 * Devuelve los 10 dígitos o `null`. Acepta espacios, guiones y paréntesis, y el prefijo «+52» o «52» seguido de exactamente 10
 * dígitos. Rechaza todo lo demás: números cortos o largos, el viejo «+521» de 13 dígitos, letras y otros símbolos. Nunca toma
 * «los últimos 10» de algo más largo.
 */
export function telefonoGimnasio(entrada: unknown): string | null {
  if (typeof entrada !== 'string') return null;
  const texto = entrada.trim();
  // Solo dígitos, espacios, guiones y paréntesis; el «+» únicamente al inicio.
  if (!/^\+?[\d\s\-()]+$/.test(texto)) return null;
  const conMas = texto.startsWith('+');
  const digitos = texto.replace(/\D/g, '');
  if (conMas) {
    return digitos.length === 12 && digitos.startsWith('52')
      ? digitos.slice(2)
      : null;
  }
  if (digitos.length === 10) return digitos;
  if (digitos.length === 12 && digitos.startsWith('52')) return digitos.slice(2);
  return null;
}

/** Lo mismo, pero con el error 400 que ve la persona. */
export function exigirTelefonoGimnasio(entrada: unknown): string {
  const telefono = telefonoGimnasio(entrada);
  if (!telefono) throw new BadRequestException(MSG_TELEFONO);
  return telefono;
}
