import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "demo" }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const fetchPublicTenant = vi.fn();
const fetchPublicCatalog = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, fetchPublicTenant, fetchPublicCatalog, fetchPublicPuntosEnvio: vi.fn().mockResolvedValue([]) };
});

const { default: TiendaPage } = await import("./page");
const { ApiError, CODIGO_TIENDA_NO_DISPONIBLE } = await import("@/lib/api");

describe("Tienda: negocio en borrador", () => {
  afterEach(cleanup);

  it("muestra el mensaje amable de «todavía no disponible», no el de negocio inexistente", async () => {
    fetchPublicTenant.mockRejectedValue(new ApiError("Esta tienda todavía no está disponible", 404, CODIGO_TIENDA_NO_DISPONIBLE));
    render(<TiendaPage />);
    expect(await screen.findByText("Esta tienda todavía no está disponible")).toBeTruthy();
    expect(screen.queryByText("No encontramos este negocio.")).toBeNull();
    expect(fetchPublicCatalog).not.toHaveBeenCalled();
  });

  it("un slug inexistente (404 sin código) conserva su texto de siempre", async () => {
    fetchPublicTenant.mockRejectedValue(new ApiError("Negocio no encontrado", 404));
    render(<TiendaPage />);
    expect(await screen.findByText("No encontramos este negocio.")).toBeTruthy();
  });
});
