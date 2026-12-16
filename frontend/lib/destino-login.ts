import { esTipoConocido } from "./tipos-negocio";

const DESTINO_POR_DEFECTO = "/dashboard";

/**
 * A dónde cae quien inicia sesión si no venía de una ruta concreta. Mayoreo: Inicio (los 3 roles). Menudeo y hotel: el Operador en
 * Pedidos (no ve Inicio), Gerente y Dueño en Inicio. Un tipo desconocido va a Inicio, donde el panel le muestra «no habilitado».
 */
export function destinoPorDefectoTrasLogin(tipoStorefront: string, rol: string): string {
  // Gimnasio y tipos desconocidos caen en Inicio.
  if (!esTipoConocido(tipoStorefront)) return DESTINO_POR_DEFECTO;
  if (tipoStorefront === "RETAIL_B2B") return DESTINO_POR_DEFECTO;
  return rol === "OPERADOR" ? "/dashboard/pedidos" : DESTINO_POR_DEFECTO;
}

/**
 * Valida el destino `next` que viaja en `/login?next=…`: solo se acepta una ruta interna del panel (`/dashboard` y
 * lo que cuelgue de él). Todo lo demás —URL absoluta, otro dominio, `//…`, `\`, caracteres de control, otras secciones
 * del sitio— devuelve null y el login usa su destino por defecto (sin redirección abierta).
 */
export function destinoSeguro(next: string | null | undefined): string | null {
  if (!next) return null;
  let ruta = next;
  // Una barra o esquema escondidos tras codificación de porcentaje no deben colarse.
  try {
    ruta = decodeURIComponent(next);
  } catch {
    return null;
  }
  if (/[\\\u0000-\u001f\u007f]/.test(ruta) || ruta.includes("//")) return null;
  const esPanel = ruta === DESTINO_POR_DEFECTO || /^\/dashboard(?:[/?#])/.test(ruta);
  if (!esPanel) return null;
  // Debe seguir siendo una ruta interna del mismo origen una vez resuelta.
  try {
    const url = new URL(next, "http://panel.invalid");
    if (url.origin !== "http://panel.invalid" || !url.pathname.startsWith(DESTINO_POR_DEFECTO)) return null;
  } catch {
    return null;
  }
  return next;
}

/** `/login?next=<ruta y parámetros actuales>`; sin destino válido (o ya en /login) queda `/login` a secas. */
export function urlLoginConDestino(pathname: string, search: string): string {
  const destino = destinoSeguro(`${pathname}${search}`);
  return destino ? `/login?next=${encodeURIComponent(destino)}` : "/login";
}

/** Destino tras iniciar sesión: el `next` de la URL si es válido; si no, `porDefecto`. */
export function destinoTrasLogin(search: string, porDefecto: string): string {
  return destinoSeguro(new URLSearchParams(search).get("next")) ?? porDefecto;
}
