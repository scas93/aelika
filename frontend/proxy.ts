import { NextRequest, NextResponse } from "next/server";
import { TIPO_GIMNASIO, prefijoStorefront } from "./lib/tipos-negocio";

// Host que sirve el catálogo público (ej. "pide.aelika.com" en producción,
// "pide.localhost:3000" en desarrollo). Peticiones a ese host se reescriben
// internamente a /tienda/{resto de la ruta} o /mayoreo/{resto de la ruta}
// según el tipoStorefront del tenant, sin exponer ese prefijo en la URL.
const STOREFRONT_HOST = process.env.STOREFRONT_HOST;

// Mismo backend que ya consume el resto del frontend (ver API_URL en
// lib/api.ts) — proxy.ts no puede importar ese módulo (corre fuera del
// árbol de renderizado, ver nota de Next sobre no depender de módulos/
// globals compartidos aquí), así que resuelve la URL por su cuenta con el
// mismo nombre de variable y el mismo default.
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

// Tiempo máximo para la consulta de tipoStorefront antes de rendirse y
// tratarla como fallo — evita que un backend lento o caído cuelgue cada
// visita al storefront público indefinidamente.
const TIMEOUT_MS = 2000;

/**
 * Resuelve tipoStorefront para un slug consultando GET /public/tenants/:slug
 * (expuesto en la fase previa de este cambio). Sin caché deliberadamente —
 * se evaluó agregar una (memoria en el módulo, TTL corto) pero se decidió
 * no hacerlo todavía: hoy no hay tráfico real de producción bajo este host
 * (0 tenants B2B activos, tráfico de staging/local bajo), así que se prefiere
 * medir el impacto real antes de construir una mitigación. Revisar si el
 * volumen crece.
 *
 * `null` significa "no se pudo determinar" (tenant no encontrado, error de
 * red, timeout, respuesta inesperada) — nunca lanza, el caller decide el
 * fallback.
 */
async function resolverTipoStorefront(slug: string): Promise<{ tipo: string | null; borrador: boolean; gimnasio?: boolean }> {
  try {
    const res = await fetch(`${API_URL}/public/tenants/${encodeURIComponent(slug)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      // Tienda en borrador: 404 con código estable. Se marca para no indexarla; el tipo queda sin determinar (cae a /tienda).
      if (res.status === 404) {
        const body: unknown = await res.json().catch(() => null);
        const borrador =
          typeof body === "object" && body !== null && (body as { code?: unknown }).code === "TIENDA_NO_DISPONIBLE";
        // Un gimnasio publicado no existe para las rutas de comercio (404), pero el cuerpo dice su tipo: va a su tienda.
        const gimnasio = borrador && (body as { tipoStorefront?: unknown }).tipoStorefront === TIPO_GIMNASIO;
        return gimnasio ? { tipo: TIPO_GIMNASIO, borrador: false, gimnasio } : { tipo: null, borrador };
      }
      console.warn(`proxy: la API respondió ${res.status} al consultar el tipo de storefront`);
      return { tipo: null, borrador: false };
    }
    const data: unknown = await res.json();
    if (
      typeof data === "object" &&
      data !== null &&
      "tipoStorefront" in data &&
      typeof (data as { tipoStorefront: unknown }).tipoStorefront === "string"
    ) {
      return { tipo: (data as { tipoStorefront: string }).tipoStorefront, borrador: false };
    }
    return { tipo: null, borrador: false };
  } catch (error) {
    console.warn(`proxy: no se pudo consultar el tipo de storefront (${error instanceof Error ? error.name : "error"})`);
    // Red caída, timeout (AbortSignal.timeout lanza), JSON inválido, etc. —
    // todos tratados igual: no se pudo determinar, ver fallback en proxy().
    return { tipo: null, borrador: false };
  }
}

export async function proxy(request: NextRequest) {
  if (!STOREFRONT_HOST) return NextResponse.next();

  const host = request.headers.get("host") ?? "";
  if (host !== STOREFRONT_HOST) return NextResponse.next();

  const url = request.nextUrl.clone();
  const slug = url.pathname.split("/").filter(Boolean)[0] ?? "";

  // Sin slug (ej. host visitado en "/") no hay nada que consultar — mismo
  // fallback que un tenant no encontrado: /tienda, el comportamiento de
  // siempre antes de este cambio.
  const { tipo: tipoStorefront, borrador, gimnasio } = slug
    ? await resolverTipoStorefront(slug)
    : { tipo: null, borrador: false, gimnasio: false };

  // Fallback deliberado a /tienda ante cualquier fallo de la consulta
  // (tenant inexistente, red caída, timeout) — no queremos que un error
  // transitorio del backend rompa el acceso al storefront; /tienda es el
  // comportamiento que ya existía antes de este cambio, así que un fallo
  // nunca deja al visitante peor de lo que estaba.
  // Solo mayoreo va a su portal. Hotel, menudeo, «no se pudo determinar» y un tipo desconocido van a /tienda: ahí la página
  // decide (un tipo desconocido muestra «esta tienda no está disponible»).
  const prefijo = gimnasio ? "/gimnasio" : prefijoStorefront(tipoStorefront);

  url.pathname = `${prefijo}${url.pathname}`;
  const respuesta = NextResponse.rewrite(url);
  // Tienda en borrador: que los buscadores no la indexen mientras no se publique (las publicadas no llevan esta cabecera).
  if (borrador) respuesta.headers.set("X-Robots-Tag", "noindex, nofollow");
  return respuesta;
}

// /api-portal/* (rewrite de next.config.ts hacia la API del portal) pasa sin reescribirse y sin consultar el tipo de
// storefront: no es una ruta de negocio.
export const config = {
  matcher: ["/((?!_next|api-portal(?:/|$)|favicon.ico).*)"],
};
