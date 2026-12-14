export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Misma regla en la consulta de disponibilidad y en el alta. */
export const SLUG_MIN = 3;
export const SLUG_MAX = 60;

/**
 * Slugs que ningún negocio NUEVO puede usar (los ya existentes no se tocan): rutas del frontend y de la API, y nombres
 * técnicos o de la marca. Al agregar una ruta de primer nivel, súmala aquí.
 */
export const SLUGS_RESERVADOS: ReadonlySet<string> = new Set([
  // Rutas del frontend
  'dashboard',
  'lealtad',
  'login',
  'logout',
  'mayoreo',
  'registrar-negocio',
  'register',
  'tienda',
  'zz-preview',
  'api-portal',
  // Controladores de la API
  'adopcion',
  'aelika-scan',
  'auth',
  'categories',
  'clientes',
  'clientes-b',
  'codigos-descuento-b',
  'dias-sin-entrega',
  'health',
  'internal',
  'modifier-groups',
  'notificaciones',
  'orders',
  'payments',
  'pedidos-b',
  'platform',
  'portal',
  'products',
  'promotions',
  'public',
  'puntos-envio',
  'reglas',
  'tenant',
  'users',
  'webhooks',
  // Técnicos y de marca
  'admin',
  'administrador',
  'aelika',
  'aelikapp',
  'api',
  'app',
  'assets',
  'ayuda',
  'blog',
  'cdn',
  'checkout',
  'correo',
  'cuenta',
  'help',
  'mail',
  'pedido',
  'pedidos',
  'pide',
  'planes',
  'precios',
  'privacidad',
  'registro',
  'root',
  'signin',
  'signup',
  'smtp',
  'soporte',
  'staging',
  'static',
  'support',
  'terminos',
  'verificar',
  'www',
]);

export function slugPermitido(slug: string): boolean {
  return (
    slug.length >= SLUG_MIN &&
    slug.length <= SLUG_MAX &&
    SLUG_PATTERN.test(slug) &&
    !SLUGS_RESERVADOS.has(slug)
  );
}
