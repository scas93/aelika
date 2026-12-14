import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarcaSection from "./marca-section";
import { puedeVerAjustes, puedeVerSubmodulo } from "./acceso";

const api = { fetchMarca: vi.fn(), actualizarMarca: vi.fn(), quitarLogo: vi.fn() };
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchMarca: (t: string) => api.fetchMarca(t),
  actualizarMarca: (t: string, p: unknown) => api.actualizarMarca(t, p),
  quitarLogo: (t: string) => api.quitarLogo(t),
}));

const MARCA = { nombre: "Carnicería Lira", slug: "lira", tipoStorefront: "RETAIL_B2C", logoUrl: "https://img.test/l.png", colorMarca: null, pasoAlta: null };
const radio = (nombre: string) => screen.getByRole("radio", { name: nombre }) as HTMLInputElement;

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchMarca.mockResolvedValue(MARCA);
});
afterEach(cleanup);

describe("Ajustes → Negocio · marca", () => {
  it("el Admin guarda el color y quita el logo", async () => {
    api.actualizarMarca.mockResolvedValue({ ...MARCA, colorMarca: "AZUL" });
    api.quitarLogo.mockResolvedValue({ ...MARCA, logoUrl: null, colorMarca: "AZUL" });
    render(<MarcaSection token="t" puedeEditar />);
    await screen.findByRole("radio", { name: "Tinta" });
    expect(radio("Tinta").checked).toBe(true);
    fireEvent.click(radio("Azul"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar color" }));
    await screen.findByText(/Color guardado/);
    expect(api.actualizarMarca).toHaveBeenCalledWith("t", { colorMarca: "AZUL" });
    fireEvent.click(screen.getByRole("button", { name: "Quitar" }));
    await waitFor(() => expect(screen.queryByAltText("Logo actual")).toBeNull());
    expect(screen.getByTestId("vista-previa").textContent).toContain("CL");
  });

  it("el Gerente la ve sin poder cambiarla; el Operador no entra", async () => {
    render(<MarcaSection token="t" puedeEditar={false} />);
    await screen.findByAltText("Logo actual");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByLabelText("Archivo del logo")).toBeNull();
    expect(radio("Azul").disabled).toBe(true);
    expect(puedeVerSubmodulo("GERENTE", "/dashboard/ajustes/negocio")).toBe(true);
    expect(puedeVerAjustes("OPERADOR")).toBe(false);
    expect(puedeVerSubmodulo("OPERADOR", "/dashboard/ajustes/negocio")).toBe(false);
  });

  it("en mayoreo u hotel solo aparece el logo", async () => {
    api.fetchMarca.mockResolvedValue({ ...MARCA, tipoStorefront: "RETAIL_B2B" });
    render(<MarcaSection token="t" puedeEditar />);
    await screen.findByAltText("Logo actual");
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByTestId("vista-previa")).toBeNull();
  });
});
