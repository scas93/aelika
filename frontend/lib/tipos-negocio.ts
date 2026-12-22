/**
 * Tipos de negocio que el frontend sabe pintar. Cualquier otro valor que llegue del backend (un tipo nuevo desplegado antes que el
 * frontend, o un dato inesperado) es «desconocido»: el panel y la tienda fallan cerrados, nunca caen a las pantallas de menudeo.
 *
 * Distinto de «no se pudo determinar» (el backend no respondió): ese caso no pasa por aquí. En el panel equivale a la sesión sin
 * cargar (el usuario vuelve al login) y en el proxy de la tienda se queda en `/tienda` como siempre.
 *
 * Agregar un valor a `TipoStorefront` del backend NO lo vuelve conocido aquí: hay que sumarlo a esta lista y a cada pantalla
 * que lo admita.
 */
export const TIPOS_CONOCIDOS = ["RETAIL_B2C", "RETAIL_B2B", "HOTEL"] as const;

/**
 * El gimnasio va APARTE de `TIPOS_CONOCIDOS` a propósito: esa lista es la de quienes usan las pantallas y el menú de menudeo,
 * mayoreo u hotel. El gimnasio tiene panel propio (ver docs/gimnasio.md) y cada pantalla que lo admita lo pide por nombre.
 */
export const TIPO_GIMNASIO = "GIMNASIO";

export type TipoConocido = (typeof TIPOS_CONOCIDOS)[number];

export function esTipoConocido(tipo: unknown): tipo is TipoConocido {
  return typeof tipo === "string" && (TIPOS_CONOCIDOS as readonly string[]).includes(tipo);
}

/** Rutas del panel que existen para un gimnasio. Cualquier otra muestra «no habilitado». */
export const PREFIJO_PANEL_GIMNASIO = "/dashboard/gimnasio";
export const RUTAS_PANEL_GIMNASIO: readonly string[] = [
  "/dashboard",
  "/dashboard/cambiar-password",
  "/dashboard/gimnasio/clases",
  "/dashboard/gimnasio/paquetes",
  "/dashboard/gimnasio/disciplinas",
  "/dashboard/gimnasio/socios",
  "/dashboard/gimnasio/pendientes",
  "/dashboard/gimnasio/pagos",
  "/dashboard/gimnasio/ajustes",
  "/dashboard/gimnasio/ajustes/negocio",
  "/dashboard/gimnasio/ajustes/paquetes",
  "/dashboard/gimnasio/ajustes/pagos",
  "/dashboard/gimnasio/ajustes/usuarios",
  "/dashboard/gimnasio/usuarios",
];

/** ¿Existe esta ruta en el panel de un gimnasio? Las de la lista y el detalle de un socio (`/socios/<id>`) y la lista de asistencia de una clase (`/lista/<id>`), de un solo nivel. */
export function esRutaDePanelGimnasio(pathname: string) {
  return RUTAS_PANEL_GIMNASIO.includes(pathname) || /^\/dashboard\/gimnasio\/(socios|lista)\/[^/]+$/.test(pathname);
}

/** `code` con el que la API rechaza (403) a un negocio de tipo no soportado. Solo este código marca el tipo de la sesión como desconocido. */
export const CODIGO_TIPO_NO_SOPORTADO = "TIPO_NEGOCIO_NO_SOPORTADO";

/** Valor que toma `tipoStorefront` en la sesión cuando la API lo rechazó por tipo no soportado: no está en `TIPOS_CONOCIDOS`. */
export const TIPO_DESCONOCIDO = "DESCONOCIDO";

/** Qué hace la tienda pública de menudeo (`/tienda/[slug]`) según el tipo que informa la API. */
export type DecisionTienda = "mayoreo" | "menudeo" | "no-disponible";

/**
 * Mayoreo se lleva a su portal; menudeo y hotel siguen como hoy (hotel pide el catálogo y la API le responde 404, como siempre);
 * un tipo desconocido no pide catálogo ni permite pedir: «esta tienda no está disponible».
 */
export function decisionTienda(tipo: unknown): DecisionTienda {
  if (tipo === "RETAIL_B2B") return "mayoreo";
  if (tipo === "RETAIL_B2C" || tipo === "HOTEL") return "menudeo";
  return "no-disponible";
}

/** Prefijo con el que el proxy reescribe una ruta del host de la tienda. `null` = no se pudo determinar: `/tienda`, como siempre. */
export function prefijoStorefront(tipo: string | null): "/mayoreo" | "/tienda" {
  return tipo === "RETAIL_B2B" ? "/mayoreo" : "/tienda";
}
