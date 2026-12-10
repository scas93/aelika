import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => {
  const scope = { setTag: vi.fn(), setFingerprint: vi.fn() };
  return {
    scope,
    init: vi.fn(),
    captureException: vi.fn(),
    withScope: vi.fn((f: (s: typeof scope) => void) => f(scope)),
    globalHandlersIntegration: vi.fn(),
    linkedErrorsIntegration: vi.fn(),
    eventFiltersIntegration: vi.fn(),
  };
});
vi.mock("@sentry/browser", () => sentry);

async function cargar(dsn: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", dsn);
  return import("./monitoreo");
}

const errorApi = (status: number) => Object.assign(new Error("El negocio está cerrado"), { status });

describe("monitoreo de la tienda", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllEnvs());

  it("sin DSN no carga ni envía nada", async () => {
    const m = await cargar("");
    m.activarMonitoreo("mi-negocio");
    m.reportarError(new Error("x"), { paso: "tienda" });
    await new Promise((r) => setTimeout(r, 0));
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("un rechazo 4xx no es error; un 5xx sí", async () => {
    const m = await cargar("https://x@sentry.example/1");
    m.activarMonitoreo("mi-negocio");
    m.reportarFalloApi(errorApi(409), { paso: "crear_pedido" });
    m.reportarFalloApi(errorApi(503), { paso: "crear_pedido" });
    await vi.waitFor(() => expect(sentry.captureException).toHaveBeenCalledTimes(1));
    expect(sentry.scope.setTag).toHaveBeenCalledWith("tipo", "error");
  });

  it("los fallos de red se agrupan en una sola incidencia", async () => {
    const m = await cargar("https://x@sentry.example/1");
    m.activarMonitoreo("mi-negocio");
    m.reportarFalloApi(new TypeError("Failed to fetch"), { paso: "cargar_tienda" });
    await vi.waitFor(() => expect(sentry.captureException).toHaveBeenCalled());
    expect(sentry.scope.setFingerprint).toHaveBeenCalledWith(["red-navegador"]);
  });

  it("no envía datos personales y descarta lo ocurrido fuera de la tienda", async () => {
    const m = await cargar("https://x@sentry.example/1");
    const salir = m.activarMonitoreo("mi-negocio");
    const evento = m.sanearEvento({
      type: undefined,
      request: { url: "https://x" },
      user: { ip_address: "1.2.3.4" },
      exception: { values: [{ value: "falló a@b.com 5512345678" }] },
    });
    expect(evento?.request).toBeUndefined();
    expect(evento?.user).toBeUndefined();
    expect(evento?.exception?.values?.[0].value).toBe("falló [correo] [número]");
    expect(evento?.tags?.negocio).toBe("mi-negocio");
    salir();
    expect(m.sanearEvento({ type: undefined })).toBeNull();
  });
});
