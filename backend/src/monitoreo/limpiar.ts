// Limpieza de datos personales y secretos en cualquier texto que vaya a Sentry o a los logs (ver docs/monitoreo.md).
const MAX_LARGO = 500;

const REEMPLAZOS: [RegExp, string][] = [
  [/\b(?:pi|seti)_[A-Za-z0-9]+_secret_[A-Za-z0-9]+/g, '[secreto]'],
  [/\b(?:sk|rk|whsec)_[A-Za-z0-9_]{8,}/g, '[secreto]'],
  [/\bbot\d+:[A-Za-z0-9_-]+/g, 'bot[secreto]'],
  [/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [secreto]'],
  [/[^\s<>()"'=:,;]+@[^\s<>()"'=:,;]+\.[A-Za-z]{2,}/g, '[correo]'],
  // Postgres: "Key (columna)=(valor) already exists".
  [/=\([^)]*\)/g, '=([dato])'],
  // Parámetros de una URL.
  [/(https?:\/\/[^\s?#]+)[?#][^\s"')]*/g, '$1'],
  [/\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b/gi, '[rfc]'],
  // Teléfonos, tarjetas y cualquier otra tira de 7+ dígitos. No toca UUIDs ni ids con letras.
  [/(?<![\w-])\+?\d(?:[\s().-]{0,2}\d){6,}(?![\w-])/g, '[número]'],
];

export function limpiar(texto: string): string {
  let salida = texto;
  for (const [patron, reemplazo] of REEMPLAZOS) salida = salida.replace(patron, reemplazo);
  return salida.length > MAX_LARGO ? `${salida.slice(0, MAX_LARGO)}…` : salida;
}

/** Mensaje de un error, apto para registrar. Los de Prisma pueden incluir la consulta con sus datos: solo nombre y código. */
export function mensajeSeguro(error: unknown): string {
  if (error instanceof Error) {
    if (error.name.startsWith('PrismaClient')) {
      const codigo = (error as { code?: unknown }).code;
      return typeof codigo === 'string' ? `${error.name} ${codigo}` : error.name;
    }
    return limpiar(error.message);
  }
  return limpiar(String(error));
}
