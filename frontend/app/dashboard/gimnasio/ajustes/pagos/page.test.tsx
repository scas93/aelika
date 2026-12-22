import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

let rol = "DUENO";
const llamadas: string[] = [];
let estado: object = { estado: "SIN_CONECTAR", depositosHabilitados: null, configurado: true };
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { rol, tenant: { tipoStorefront: "GIMNASIO" } } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/dashboard/gimnasio/ajustes/pagos" }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fetchStripeGimnasio: vi.fn(async () => {
    llamadas.push("estado");
    return estado;
  }),
  conectarStripeGimnasio: vi.fn(async () => {
    llamadas.push("conectar");
    return { url: "about:blank" };
  }),
}));
const { default: Pagina } = await import("./page");

afterEach(() => {
  cleanup();
  llamadas.length = 0;
  rol = "DUENO";
});

describe("Ajustes › Pagos (etapa 5a)", () => {
  it("el Gerente no monta la pantalla ni pide nada", () => {
    rol = "GERENTE";
    render(<Pagina />);
    expect(screen.getByText("No tienes permiso para ver esta sección.")).toBeTruthy();
    expect(llamadas).toEqual([]);
  });

  it("sin conectar: lo dice y ofrece conectar", async () => {
    render(<Pagina />);
    expect(await screen.findByText("Sin conectar")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Conectar Stripe" }));
    await waitFor(() => expect(llamadas).toContain("conectar"));
  });

  it("en proceso: ofrece terminar el registro", async () => {
    estado = { estado: "EN_PROCESO", depositosHabilitados: false, configurado: true };
    render(<Pagina />);
    expect(await screen.findByText("En proceso")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Terminar registro en Stripe" })).toBeTruthy();
  });

  it("conectada: lo dice y ya no ofrece conectar", async () => {
    estado = { estado: "CONECTADA", depositosHabilitados: true, configurado: true };
    render(<Pagina />);
    expect(await screen.findByText("Conectada")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
