import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "demo" }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const fetchPublicTenant = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, fetchPublicTenant, fetchPublicCatalog: vi.fn().mockResolvedValue({ categories: [], promotions: [] }), fetchPublicPuntosEnvio: vi.fn().mockResolvedValue([]) };
});

const { default: TiendaPage } = await import("./page");

const TENANT = { nombre: "Panadería La Espiga", tipoStorefront: "RETAIL_B2C", logoUrl: null, horarioAtencion: null, ubicacion: null, abierto: true };

async function abrir(extra: Record<string, unknown>) {
  fetchPublicTenant.mockResolvedValue({ ...TENANT, ...extra });
  const { container } = render(<TiendaPage />);
  await screen.findByRole("heading", { name: "Hola, ¿qué necesitas hoy?" });
  return { raiz: container.querySelector("[data-marca]")!, header: container.querySelector("header")! };
}

describe("Tienda: marca del negocio", () => {
  afterEach(cleanup);

  it("aplica el color elegido y, sin logo, muestra las iniciales", async () => {
    const { raiz, header } = await abrir({ colorMarca: "ROSA" });
    expect(raiz.getAttribute("data-marca")).toBe("ROSA");
    expect(header.textContent).toContain("LE");
  });

  it.each([null, undefined, "VERDE"])("con color %s se ve en Tinta y no se rompe", async (colorMarca) => {
    const { raiz } = await abrir({ colorMarca });
    expect(raiz.getAttribute("data-marca")).toBe("TINTA");
  });

  it("negocio que nunca configuró su marca: sin logo no aparece nada en el encabezado, como antes", async () => {
    const { header } = await abrir({ colorMarca: null });
    expect(header.textContent).not.toContain("LE");
    expect(header.querySelector("img")).toBeNull();
  });

  it("su logo cargado por base de datos se sigue viendo", async () => {
    const { header } = await abrir({ colorMarca: null, logoUrl: "https://otro.com/logo.png" });
    expect(header.querySelector("img")!.getAttribute("src")).toBe("https://otro.com/logo.png");
  });
});
