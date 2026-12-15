import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getNavItems } from "../nav-items";
import MiLigaPage from "./page";

const api = { fetchTienda: vi.fn(), publicarTienda: vi.fn() };
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchTienda: (t: string) => api.fetchTienda(t),
  publicarTienda: (t: string) => api.publicarTienda(t),
}));
let rol = "DUENO";
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { rol } }) }));

const tienda = (estadoTienda: string) => ({ aplica: true, estadoTienda, url: "https://pide.aelika.com/la-espiga", slug: "la-espiga", tieneProductos: true, pasoAlta: null });

beforeEach(() => {
  rol = "DUENO";
  vi.clearAllMocks();
  api.publicarTienda.mockResolvedValue({});
});
afterEach(cleanup);

describe("Mi liga y QR", () => {
  it("publicada: liga, ver tienda, copiar y descargar QR; sin botón de publicar", async () => {
    api.fetchTienda.mockResolvedValue(tienda("PUBLICADA"));
    const escribir = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: escribir } });
    render(<MiLigaPage />);
    await screen.findByText("Publicada");
    expect((screen.getByLabelText("Liga de tu tienda") as HTMLInputElement).value).toBe("pide.aelika.com/la-espiga");
    screen.getByRole("button", { name: "Ver mi tienda" });
    screen.getByRole("img", { name: "Código QR de tu tienda" });
    screen.getByRole("button", { name: "Descargar QR" });
    expect(screen.queryByRole("button", { name: "Publicar tienda" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copiar liga" }));
    await screen.findByText("Liga copiada");
    expect(escribir).toHaveBeenCalledWith("https://pide.aelika.com/la-espiga");
  });

  it("borrador: avisa y publica con la misma confirmación", async () => {
    api.fetchTienda.mockResolvedValueOnce(tienda("BORRADOR")).mockResolvedValue(tienda("PUBLICADA"));
    render(<MiLigaPage />);
    await screen.findByText("Tu tienda está en borrador.");
    screen.getByText("Esta liga funcionará cuando publiques tu tienda.");
    expect(screen.queryByRole("button", { name: "Ver mi tienda" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Publicar tienda" }));
    screen.getByText("¿Publicar tu tienda?");
    fireEvent.click(screen.getByRole("button", { name: "Publicar" }));
    await screen.findByText("Publicada");
    expect(api.publicarTienda).toHaveBeenCalledTimes(1);
  });

  it("el Gerente no puede publicar", async () => {
    rol = "GERENTE";
    api.fetchTienda.mockResolvedValue(tienda("BORRADOR"));
    render(<MiLigaPage />);
    await waitFor(() => screen.getByText(/Solo el Admin puede publicarla/));
    expect(screen.queryByRole("button", { name: "Publicar tienda" })).toBeNull();
  });

  it("solo aparece en el menú de menudeo, para Admin y Gerente", () => {
    const hay = (...a: Parameters<typeof getNavItems>) => getNavItems(...a).some((i) => i.href === "/dashboard/mi-liga");
    expect(hay("DUENO", "RETAIL_B2C")).toBe(true);
    expect(hay("GERENTE", "RETAIL_B2C")).toBe(true);
    expect(hay("OPERADOR", "RETAIL_B2C")).toBe(false);
    expect(hay("DUENO", "RETAIL_B2B")).toBe(false);
  });
});
