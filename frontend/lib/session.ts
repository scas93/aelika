import type { Session } from "./api";
import { urlLoginConDestino } from "./destino-login";

const STORAGE_KEY = "aelika_session";

export function saveSession(session: Session) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function loadSession(): Session | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Session;
  } catch {
    return null;
  }
}

export function clearSession() {
  localStorage.removeItem(STORAGE_KEY);
}

const AVISO_KEY = "aelika_aviso_login";
export const AVISO_SESION_INVALIDA =
  "Tu sesión terminó: tu usuario fue desactivado o la sesión venció. Inicia sesión de nuevo o contacta al Admin del negocio.";

/** Evento de ventana con el que `request()` avisa a la sesión del panel que la API rechazó al negocio por tipo no soportado. */
export const EVENTO_TIPO_NO_SOPORTADO = "aelika:tipo-no-soportado";

export function avisarTipoNoSoportado() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(EVENTO_TIPO_NO_SOPORTADO));
}

// Limpia la sesión local, deja un aviso para el login y manda a /login (recarga completa para cortar cualquier estado).
export function avisarSesionInvalida() {
  if (typeof window === "undefined") return;
  clearSession();
  try {
    sessionStorage.setItem(AVISO_KEY, AVISO_SESION_INVALIDA);
  } catch {
    // sin sessionStorage el login simplemente no muestra aviso
  }
  if (window.location.pathname !== "/login") {
    window.location.replace(urlLoginConDestino(window.location.pathname, window.location.search));
  }
}

export function consumirAvisoLogin(): string | null {
  try {
    const aviso = sessionStorage.getItem(AVISO_KEY);
    sessionStorage.removeItem(AVISO_KEY);
    return aviso;
  } catch {
    return null;
  }
}

// Alta a medias: token propio del alta (no es sesión de panel) y el registro que espera su código.
const ALTA_KEY = "aelika_alta";
const PENDIENTE_KEY = "aelika_alta_pendiente";

export const saveAlta = (accessToken: string) => localStorage.setItem(ALTA_KEY, accessToken);
export const loadAlta = () => localStorage.getItem(ALTA_KEY);
export const clearAlta = () => localStorage.removeItem(ALTA_KEY);

export interface RegistroPorVerificar {
  registroId: string;
  email: string;
}

export function savePendiente(p: RegistroPorVerificar | null) {
  if (p) sessionStorage.setItem(PENDIENTE_KEY, JSON.stringify({ registroId: p.registroId, email: p.email }));
  else sessionStorage.removeItem(PENDIENTE_KEY);
}

export function loadPendiente(): RegistroPorVerificar | null {
  try {
    return JSON.parse(sessionStorage.getItem(PENDIENTE_KEY) ?? "null") as RegistroPorVerificar | null;
  } catch {
    return null;
  }
}
