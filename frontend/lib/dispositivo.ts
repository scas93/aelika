// Credencial que el servidor da tras un login correcto (ver backend/src/auth/dispositivo.ts). Se guarda por correo y se manda
// en el siguiente: así este dispositivo tiene su propio contador de intentos. No sirve para entrar.
const CLAVE = "aelika_dispositivos";

const porCorreo = (email: string) => email.trim().toLowerCase();

function leer(): Record<string, string> {
  try {
    const datos: unknown = JSON.parse(localStorage.getItem(CLAVE) ?? "{}");
    return datos && typeof datos === "object" ? (datos as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export const dispositivoDe = (email: string): string | undefined => leer()[porCorreo(email)];

export function guardarDispositivo(email: string, credencial: string) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ ...leer(), [porCorreo(email)]: credencial }));
  } catch {
    // Sin almacenamiento (modo privado estricto): el login funciona igual.
  }
}
