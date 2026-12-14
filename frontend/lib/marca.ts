/** Color principal de la marca (mismos valores que el enum ColorMarca del backend). Los tonos viven en app/globals.css. */
export type ColorMarca = "AZUL" | "VIOLETA" | "ROSA" | "TINTA";

export const COLORES_MARCA: { value: ColorMarca; nombre: string }[] = [
  { value: "AZUL", nombre: "Azul" },
  { value: "VIOLETA", nombre: "Violeta" },
  { value: "ROSA", nombre: "Rosa" },
  { value: "TINTA", nombre: "Tinta" },
];

/** Sin color, o con uno que esta versión no conoce, se usa Tinta (el aspecto de siempre). */
export function colorDeMarca(valor: string | null | undefined): ColorMarca {
  return COLORES_MARCA.some((c) => c.value === valor) ? (valor as ColorMarca) : "TINTA";
}

const SIN_INICIAL = new Set(["de", "del", "la", "las", "el", "los", "y", "e"]);
const ARTICULOS = new Set(["la", "las", "el", "los"]);

/**
 * Dos letras para el círculo sin logo. Si el nombre termina en artículo + palabra, esas dos (como en el diseño:
 * «Panadería La Espiga» → LE); si no, las dos primeras palabras sin contar artículos ni preposiciones.
 */
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  const utiles = palabras.filter((p) => !SIN_INICIAL.has(p.toLowerCase()));
  const elegidas = ARTICULOS.has(palabras.at(-2)?.toLowerCase() ?? "") ? palabras.slice(-2) : (utiles.length ? utiles : palabras).slice(0, 2);
  return elegidas.map((p) => (p.match(/[\p{L}\p{N}]/u)?.[0] ?? "").toUpperCase()).join("");
}

export const MAX_LOGO_BYTES = 5 * 1024 * 1024;
export const MSG_LOGO_INVALIDO = "Sube un archivo PNG o JPG de hasta 5 MB.";

/** Revisión rápida antes de subir; el servidor vuelve a revisar el contenido. */
export function errorDeArchivoLogo(file: File): string | null {
  return !["image/png", "image/jpeg"].includes(file.type) || file.size > MAX_LOGO_BYTES ? MSG_LOGO_INVALIDO : null;
}
