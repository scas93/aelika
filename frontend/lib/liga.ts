/** Dominio de las ligas de las tiendas (única fuente: STOREFRONT_HOST en next.config.ts). */
export const DOMINIO_TIENDA = process.env.NEXT_PUBLIC_STOREFRONT_DOMINIO ?? "pide.aelika.com";

/** `pide.aelika.com/<negocio>`, como se le muestra a la gente. */
export const ligaTienda = (slug = "") => `${DOMINIO_TIENDA}/${slug}`;
