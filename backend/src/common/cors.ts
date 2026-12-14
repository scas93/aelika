const DEFAULT_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://pide.localhost:3000',
];

/** Orígenes del navegador que la API acepta (CORS_ORIGINS). También limita a dónde puede regresar Stripe. */
export function corsOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS;
  if (!raw) return DEFAULT_DEV_ORIGINS;
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
