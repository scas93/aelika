import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { EVENTO_TIPO_NO_SOPORTADO } from "./session";

const fetchCurrentUser = vi.fn();
const router = { push: vi.fn(), replace: vi.fn() }; // estable: el proveedor recarga la sesión si el router cambia
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => router,
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  fetchCurrentUser: (...a: unknown[]) => fetchCurrentUser(...a),
}));
const api = await import("./api");
const { SessionProvider, useSession } = await import("./session-context");

const respuesta = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("request(): rechazo del backend por tipo no soportado", () => {
  const evento = vi.fn();
  beforeEach(() => window.addEventListener(EVENTO_TIPO_NO_SOPORTADO, evento));
  afterEach(() => {
    window.removeEventListener(EVENTO_TIPO_NO_SOPORTADO, evento);
    evento.mockReset();
    vi.restoreAllMocks();
  });

  it("403 con code TIPO_NEGOCIO_NO_SOPORTADO avisa a la sesión y la llamada sigue lanzando su error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      respuesta(403, { statusCode: 403, message: "El tipo de este negocio todavía no está habilitado para esta función", code: "TIPO_NEGOCIO_NO_SOPORTADO" }),
    );
    const error = await api.fetchTenantSettings("t").catch((e: unknown) => e);
    expect(evento).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(api.ApiError);
    expect(error).toMatchObject({ status: 403, code: "TIPO_NEGOCIO_NO_SOPORTADO", message: "El tipo de este negocio todavía no está habilitado para esta función" });
  });

  it.each([
    ["403 de permisos (rol)", 403, { statusCode: 403, message: "No tienes permiso" }],
    ["403 con otro código", 403, { statusCode: 403, message: "x", code: "MODULO_APAGADO" }],
    ["400 con el código de tipo", 400, { statusCode: 400, message: "x", code: "TIPO_NEGOCIO_NO_SOPORTADO" }],
    ["500", 500, { message: "falló" }],
  ])("%s: no dispara nada y lanza el mismo error de siempre", async (_n, status, body) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(respuesta(status, body));
    const error = await api.fetchTenantSettings("t").catch((e: unknown) => e);
    expect(evento).not.toHaveBeenCalled();
    expect(error).toMatchObject({ status, message: body.message });
  });

  it("una ruta pública (sin sesión) no dispara nada aunque traiga el código", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(respuesta(403, { message: "x", code: "TIPO_NEGOCIO_NO_SOPORTADO" }));
    await api.fetchPublicTenant("demo").catch(() => undefined);
    expect(evento).not.toHaveBeenCalled();
  });
});

function Consumidor() {
  const { user } = useSession();
  return <p data-testid="tipo">{String(user.tenant?.tipoStorefront)}</p>;
}
const sesionDe = (tenant: unknown) => ({ id: "u", nombre: "A", email: "a@x.mx", rol: "DUENO", tenantId: "t", tenant });
const tenant = (tipoStorefront: string) => ({ nombre: "N", tipoStorefront, slug: "n", modulosDesactivados: [], ubicacion: null, estadoTienda: "PUBLICADA", publicadaAt: null, cuenta: {} });

describe("sesión del panel ante el rechazo por tipo no soportado", () => {
  beforeEach(() => {
    localStorage.setItem("aelika_session", JSON.stringify({ accessToken: "tok", user: { id: "u", tenantId: "t", email: "a@x.mx", rol: "DUENO" } }));
    fetchCurrentUser.mockReset();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const avisar = () => act(() => void window.dispatchEvent(new Event(EVENTO_TIPO_NO_SOPORTADO)));

  it.each(["RETAIL_B2C", "RETAIL_B2B", "HOTEL"])("sin rechazo, %s queda exactamente como lo trae la API", async (tipo) => {
    fetchCurrentUser.mockResolvedValue(sesionDe(tenant(tipo)));
    render(<SessionProvider><Consumidor /></SessionProvider>);
    expect((await screen.findByTestId("tipo")).textContent).toBe(tipo);
  });

  it("con el rechazo, el tipo de la sesión pasa a desconocido y se queda así (sin volver al tipo anterior)", async () => {
    fetchCurrentUser.mockResolvedValue(sesionDe(tenant("RETAIL_B2C")));
    render(<SessionProvider><Consumidor /></SessionProvider>);
    await screen.findByTestId("tipo");
    avisar();
    expect(screen.getByTestId("tipo").textContent).toBe("DESCONOCIDO");
    // La revalidación (al volver a la pestaña) trae otra vez el tipo conocido: el marcado se conserva.
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByTestId("tipo").textContent).toBe("DESCONOCIDO");
  });

  it("una sesión sin negocio no se altera", async () => {
    fetchCurrentUser.mockResolvedValue(sesionDe(undefined));
    render(<SessionProvider><Consumidor /></SessionProvider>);
    expect((await screen.findByTestId("tipo")).textContent).toBe("undefined");
    avisar();
    expect(screen.getByTestId("tipo").textContent).toBe("undefined");
  });
});
