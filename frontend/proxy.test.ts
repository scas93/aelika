import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.stubEnv("STOREFRONT_HOST", "pide.localhost:3000");
const { proxy } = await import("./proxy");

const peticion = () => new NextRequest("http://pide.localhost:3000/demo", { headers: { host: "pide.localhost:3000" } });
const destino = (res: Response) => res.headers.get("x-middleware-rewrite") ?? "";

describe("proxy de la tienda: a dónde manda según el tipo", () => {
  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  const respondeConTipo = (tipoStorefront: unknown) =>
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ tipoStorefront }), { status: 200 }));

  it("mayoreo va a /mayoreo", async () => {
    respondeConTipo("RETAIL_B2B");
    expect(destino(await proxy(peticion()))).toContain("/mayoreo/demo");
  });

  it.each(["RETAIL_B2C", "HOTEL"])("%s va a /tienda como hoy", async (tipo) => {
    respondeConTipo(tipo);
    expect(destino(await proxy(peticion()))).toContain("/tienda/demo");
  });

  it("un tipo desconocido va a la tienda (que muestra «no disponible»), nunca al portal de mayoreo", async () => {
    respondeConTipo("GIMNASIO");
    const dest = destino(await proxy(peticion()));
    expect(dest).toContain("/tienda/demo");
    expect(dest).not.toContain("/mayoreo");
  });

  it("«no se pudo determinar» (API caída o negocio inexistente) sigue como hoy: a /tienda", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("red caída"));
    expect(destino(await proxy(peticion()))).toContain("/tienda/demo");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
    expect(destino(await proxy(peticion()))).toContain("/tienda/demo");
  });
});
