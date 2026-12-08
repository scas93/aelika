import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

let sesion: { token: string; user: { rol: string; tenant: { tipoStorefront: string } } };
vi.mock("@/lib/session-context", () => ({ useSession: () => sesion }));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
const fetchTenantSettings = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, fetchTenantSettings };
});
const { default: Pagos } = await import("./page");

afterEach(() => {
  cleanup();
  fetchTenantSettings.mockReset();
});

const ajustes = {
  stripeContactEmail: null,
  stripeAccountId: null,
  stripeChargesEnabled: false,
  stripePayoutsEnabled: false,
  modalidadesCobroB2b: ["AL_FINAL"],
};

describe("Ajustes → Pagos", () => {
  it("mayoreo (Dueño): muestra las modalidades de cobro, sin «no aplica» y sin Stripe", async () => {
    sesion = { token: "t", user: { rol: "DUENO", tenant: { tipoStorefront: "RETAIL_B2B" } } };
    fetchTenantSettings.mockResolvedValue(ajustes);
    render(<Pagos />);
    expect(await screen.findByText("Modalidades de cobro")).toBeTruthy();
    expect(screen.queryByText(/no aplica a negocios de mayoreo/)).toBeNull();
    expect(screen.queryByText(/Stripe/)).toBeNull();
  });

  it("menudeo (Dueño): sigue mostrando la conexión de Stripe, sin modalidades", async () => {
    sesion = { token: "t", user: { rol: "DUENO", tenant: { tipoStorefront: "RETAIL_B2C" } } };
    fetchTenantSettings.mockResolvedValue(ajustes);
    render(<Pagos />);
    expect(await screen.findByText(/Cobros con tarjeta \(Stripe\)/)).toBeTruthy();
    expect(screen.queryByText("Modalidades de cobro")).toBeNull();
  });

  it("quien no es Dueño no ve nada editable y no se pide la configuración", () => {
    sesion = { token: "t", user: { rol: "GERENTE", tenant: { tipoStorefront: "RETAIL_B2B" } } };
    render(<Pagos />);
    expect(screen.getByText(/exclusiva del Admin|no tiene acceso/)).toBeTruthy();
    expect(fetchTenantSettings).not.toHaveBeenCalled();
  });
});

describe("Ajustes → Pagos: pago en efectivo", () => {
  const menudeo = () => {
    sesion = { token: "t", user: { rol: "DUENO", tenant: { tipoStorefront: "RETAIL_B2C" } } };
  };
  const interruptor = () => screen.findByRole("switch", { name: /pago al recoger o al recibir/ });

  it("por defecto (campo ausente) está encendido; sin tarjeta activa no se puede apagar y se explica", async () => {
    menudeo();
    fetchTenantSettings.mockResolvedValue(ajustes);
    render(<Pagos />);
    const sw = (await interruptor()) as HTMLButtonElement;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sw.disabled).toBe(true);
    expect(screen.getByText(/primero necesitas tener activos los cobros con tarjeta/)).toBeTruthy();
  });

  it("con tarjeta activa se puede apagar", async () => {
    menudeo();
    fetchTenantSettings.mockResolvedValue({ ...ajustes, stripeAccountId: "acct_1", stripeChargesEnabled: true, aceptaEfectivo: true });
    render(<Pagos />);
    const sw = (await interruptor()) as HTMLButtonElement;
    expect(sw.disabled).toBe(false);
  });

  it("apagado y Stripe inactivo: advertencia visible y no se reactiva solo", async () => {
    menudeo();
    fetchTenantSettings.mockResolvedValue({ ...ajustes, aceptaEfectivo: false });
    render(<Pagos />);
    const sw = (await interruptor()) as HTMLButtonElement;
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("alert").textContent).toMatch(/no pueden pagar ahora/);
  });

  it("mayoreo no muestra el interruptor", async () => {
    sesion = { token: "t", user: { rol: "DUENO", tenant: { tipoStorefront: "RETAIL_B2B" } } };
    fetchTenantSettings.mockResolvedValue(ajustes);
    render(<Pagos />);
    await screen.findByText("Modalidades de cobro");
    expect(screen.queryByRole("switch")).toBeNull();
  });
});
