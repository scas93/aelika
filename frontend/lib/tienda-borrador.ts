// Solo servidor (generateMetadata de /tienda/[slug]). Mismo backend y mismo default que lib/api.ts (que es de cliente y no se importa aquí).
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const CODIGO_TIENDA_NO_DISPONIBLE = "TIENDA_NO_DISPONIBLE";
const TIMEOUT_MS = 2000;

/** true solo si la API contesta 404 con el código de tienda en borrador. Cualquier fallo (red, timeout) = false: nunca se oculta una tienda por un error pasajero. */
export async function tiendaEnBorrador(slug: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/public/tenants/${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 404) return false;
    const body: unknown = await res.json().catch(() => null);
    return typeof body === "object" && body !== null && (body as { code?: unknown }).code === CODIGO_TIENDA_NO_DISPONIBLE;
  } catch {
    return false;
  }
}
