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

describe("proxy de la tienda: rama del gimnasio", () => {
  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());
  const responde = (status: number, cuerpo: object) =>
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(cuerpo), { status }));

  it("un gimnasio publicado va a /gimnasio y sí se indexa", async () => {
    responde(404, { code: "TIENDA_NO_DISPONIBLE", tipoStorefront: "GIMNASIO" });
    const res = await proxy(peticion());
    expect(destino(res)).toContain("/gimnasio/demo");
    expect(res.headers.get("x-robots-tag")).toBeNull();
  });

  it("un gimnasio sin publicar se queda como cualquier borrador: /tienda y sin indexar", async () => {
    responde(404, { code: "TIENDA_NO_DISPONIBLE" });
    const res = await proxy(peticion());
    expect(destino(res)).toContain("/tienda/demo");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it.each([
    ["RETAIL_B2C", "/tienda/demo"],
    ["HOTEL", "/tienda/demo"],
    ["RETAIL_B2B", "/mayoreo/demo"],
  ])("%s sigue yendo a %s", async (tipo, esperado) => {
    responde(200, { tipoStorefront: tipo });
    const dest = destino(await proxy(peticion()));
    expect(dest).toContain(esperado);
    expect(dest).not.toContain("/gimnasio");
  });
});
