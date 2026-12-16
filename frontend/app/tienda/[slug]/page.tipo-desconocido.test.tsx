import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "demo" }),
  useRouter: () => ({ replace, push: vi.fn() }),
}));

const fetchPublicTenant = vi.fn();
const fetchPublicCatalog = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, fetchPublicTenant, fetchPublicCatalog, fetchPublicPuntosEnvio: vi.fn().mockResolvedValue([]) };
});

const { default: TiendaPage } = await import("./page");

describe("Tienda: tipo de negocio que la tienda no conoce", () => {
  beforeEach(() => {
    replace.mockClear();
    fetchPublicTenant.mockReset();
    fetchPublicCatalog.mockReset();
    fetchPublicCatalog.mockReturnValue(new Promise(() => undefined));
  });
  afterEach(cleanup);

  it("un tipo desconocido: «esta tienda no está disponible», sin pedir catálogo ni redirigir", async () => {
    fetchPublicTenant.mockResolvedValue({ nombre: "Somara", tipoStorefront: "TIPO_FUTURO" });
    render(<TiendaPage />);
    expect(await screen.findByText("Esta tienda no está disponible")).toBeTruthy();
    expect(fetchPublicCatalog).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("mayoreo sigue llevándose a su portal", async () => {
    fetchPublicTenant.mockResolvedValue({ nombre: "Banetto", tipoStorefront: "RETAIL_B2B" });
    render(<TiendaPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/mayoreo/demo"));
    expect(fetchPublicCatalog).not.toHaveBeenCalled();
  });

  it.each(["RETAIL_B2C", "HOTEL"])("%s sigue pidiendo el catálogo como hoy", async (tipo) => {
    fetchPublicTenant.mockResolvedValue({ nombre: "X", tipoStorefront: tipo });
    render(<TiendaPage />);
    await waitFor(() => expect(fetchPublicCatalog).toHaveBeenCalledWith("demo"));
    expect(screen.queryByText("Esta tienda no está disponible")).toBeNull();
  });
});
