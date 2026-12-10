// Monitoreo de errores (Sentry) de la tienda de menudeo (/tienda/[slug]). Ver docs/monitoreo.md.
//
//  · Sin NEXT_PUBLIC_SENTRY_DSN no se carga nada.
//  · Nunca rompe ni retrasa la tienda: el SDK se carga con import dinámico y cada función traga sus propios errores.
//  · Solo la tienda: fuera de ella los eventos se descartan.
//  · Sin datos personales: no se envían petición, usuario, grabación ni rastros automáticos, y los textos se limpian.
import type * as SentryBrowser from "@sentry/browser";

export type PasoTienda = "tienda" | "cargar_tienda" | "entrega" | "crear_pedido" | "iniciar_pago" | "confirmar_pago";

export interface ContextoTienda {
  paso: PasoTienda;
  pedidoId?: string;
  /** Fallo de red del navegador: se agrupan todos y solo alertan si se repiten. */
  red?: boolean;
}

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;
const AMBIENTE = process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || "local";
const VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "desconocida";
const REPETICION_MS = 5 * 60 * 1000;
const REPETICION_RED_MS = 30 * 1000;
const MAX_RASTROS = 10;

let sdk: typeof SentryBrowser | null = null;
let cargando = false;
let negocioActivo: string | null = null;
const pendientes: Array<(s: typeof SentryBrowser) => void> = [];
const enviados = new Map<string, number>();
// Rechazos esperados: no son errores, solo viajan como contexto si después ocurre uno.
const rastros: string[] = [];

export function limpiarTexto(texto: string): string {
  return texto
    .replace(/\b(?:pi|seti)_[A-Za-z0-9]+_secret_[A-Za-z0-9]+/g, "[secreto]")
    .replace(/[^\s<>()"'=:,;]+@[^\s<>()"'=:,;]+\.[A-Za-z]{2,}/g, "[correo]")
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s"')]*/g, "$1")
    .replace(/\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b/gi, "[rfc]")
    .replace(/(?<![\w-])\+?\d(?:[\s().-]{0,2}\d){6,}(?![\w-])/g, "[número]")
    .slice(0, 500);
}

export function sanearEvento(evento: SentryBrowser.ErrorEvent): SentryBrowser.ErrorEvent | null {
  if (negocioActivo === null) return null;
  delete evento.request;
  delete evento.user;
  delete evento.extra;
  evento.breadcrumbs = rastros.map((message) => ({ category: "rechazo", message }));
  evento.tags = {
    paso: "tienda",
    tipo: "error",
    negocio: negocioActivo,
    navegador: typeof navigator === "undefined" ? undefined : navigator.userAgent.slice(0, 200),
    ...evento.tags,
  };
  if (evento.message) evento.message = limpiarTexto(evento.message);
  for (const valor of evento.exception?.values ?? []) {
    if (valor.value) valor.value = limpiarTexto(valor.value);
  }
  return evento;
}

function cargar(): void {
  if (!DSN || typeof window === "undefined" || cargando) return;
  cargando = true;
  import("@sentry/browser")
    .then((s) => {
      s.init({
        dsn: DSN,
        environment: AMBIENTE,
        release: VERSION,
        defaultIntegrations: false,
        integrations: [
          s.globalHandlersIntegration(),
          s.linkedErrorsIntegration(),
          // Descarta lo que lanzan las extensiones del navegador.
          s.eventFiltersIntegration({ denyUrls: [/extension:\/\//i] }),
        ],
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        beforeSend: sanearEvento,
      });
      sdk = s;
      for (const accion of pendientes.splice(0)) accion(s);
    })
    .catch(() => {
      // Script bloqueado o fallo de carga: la tienda sigue igual.
      pendientes.length = 0;
    });
}

/** La tienda de `slug` está en pantalla. Devuelve la función para desactivarlo al salir. */
export function activarMonitoreo(slug: string): () => void {
  negocioActivo = slug;
  try {
    cargar();
  } catch {
    // el monitoreo nunca interrumpe nada
  }
  return () => {
    negocioActivo = null;
  };
}

export function reportarError(error: unknown, { paso, pedidoId, red = false }: ContextoTienda): void {
  if (!DSN || typeof window === "undefined") return;
  try {
    const mensaje = error instanceof Error ? error.message : String(error);
    const llave = red ? `red|${paso}` : `${paso}|${pedidoId ?? ""}|${mensaje}`;
    const ahora = Date.now();
    if (ahora - (enviados.get(llave) ?? -Infinity) < (red ? REPETICION_RED_MS : REPETICION_MS)) return;
    enviados.set(llave, ahora);

    const enviar = (s: typeof SentryBrowser) => {
      try {
        s.withScope((scope) => {
          scope.setTag("paso", paso);
          scope.setTag("tipo", red ? "red" : "error");
          if (pedidoId) scope.setTag("pedido_id", pedidoId);
          scope.setFingerprint(red ? ["red-navegador"] : ["{{ default }}", paso]);
          s.captureException(error instanceof Error ? error : new Error(mensaje));
        });
      } catch {
        // ignorado a propósito
      }
    };
    cargar();
    if (sdk) enviar(sdk);
    else pendientes.push(enviar);
  } catch {
    // ignorado a propósito
  }
}

/** Rechazo esperado (negocio cerrado, agotado, tarjeta rechazada, validación): no genera error ni alerta. */
export function anotarRechazo(paso: PasoTienda, motivo: string): void {
  if (!DSN) return;
  rastros.push(`${paso}: ${limpiarTexto(motivo)}`);
  if (rastros.length > MAX_RASTROS) rastros.shift();
}

function esFalloDeRed(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  return error.name === "TypeError" && /fetch|load failed|network/i.test(error.message);
}

/** Una llamada a la API falló: 4xx es un rechazo esperado; 5xx, fallo de red o cualquier otra cosa es un error. */
export function reportarFalloApi(error: unknown, contexto: Omit<ContextoTienda, "red">): void {
  const estado = (error as { status?: unknown } | null)?.status;
  if (typeof estado === "number") {
    if (estado < 500) {
      anotarRechazo(contexto.paso, `${estado} ${(error as Error).message}`);
      return;
    }
    reportarError(new Error(`La API respondió ${estado} en ${contexto.paso}`), contexto);
    return;
  }
  reportarError(error, { ...contexto, red: esFalloDeRed(error) });
}
