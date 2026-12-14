// Ajustes → Pagos: estados de Stripe, el mismo criterio de «Conectado» que la tienda y el regreso desde Stripe.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StripeSection from "./stripe-section";

const api = { fetchTenantStripeStatus: vi.fn(), createTenantStripeAccount: vi.fn(), updateTenantSettings: vi.fn() };
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchTenantStripeStatus: (t: string) => api.fetchTenantStripeStatus(t),
  createTenantStripeAccount: (t: string, d: string) => api.createTenantStripeAccount(t, d),
  updateTenantSettings: (t: string, p: unknown) => api.updateTenantSettings(t, p),
}));

const assign = vi.fn();
const interruptor = () => screen.getByRole("switch", { name: "Aceptar pago con tarjeta" }) as HTMLButtonElement;
function pintar(cuenta: { cuenta: boolean; chargesEnabled: boolean; payoutsEnabled: boolean }, extra: { aceptaTarjeta?: boolean; aceptaEfectivo?: boolean } = {}) {
  const onCuenta = vi.fn();
  const onAceptaTarjeta = vi.fn();
  render(
    <StripeSection
      token="t"
      stripeContactEmail="a@b.mx"
      onStripeContactEmailUpdated={() => undefined}
      cuenta={cuenta}
      onCuenta={onCuenta}
      aceptaTarjeta={extra.aceptaTarjeta ?? true}
      aceptaEfectivo={extra.aceptaEfectivo ?? true}
      onAceptaTarjeta={onAceptaTarjeta}
    />,
  );
  return { onCuenta, onAceptaTarjeta };
}
const LISTA = { cuenta: true, chargesEnabled: true, payoutsEnabled: true };

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, pathname: "/dashboard/ajustes/pagos", search: "", assign });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Ajustes → Pagos · Stripe", () => {
  it("sin conectar: sale a Stripe en la misma pestaña pidiendo regresar a Ajustes", async () => {
    api.createTenantStripeAccount.mockResolvedValue({ url: "https://connect.stripe.test/x" });
    pintar({ cuenta: false, chargesEnabled: false, payoutsEnabled: false });
    screen.getByText("Sin conectar");
    fireEvent.click(screen.getByRole("button", { name: "Conectar con Stripe" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://connect.stripe.test/x"));
    expect(api.createTenantStripeAccount).toHaveBeenCalledWith("t", "ajustes");
  });

  it("con cobros y sin depósitos ya es «Conectado», como en la tienda, y avisa de los depósitos", async () => {
    api.fetchTenantStripeStatus.mockResolvedValue({ estado: "con_cuenta", chargesEnabled: true, payoutsEnabled: false });
    pintar({ cuenta: true, chargesEnabled: true, payoutsEnabled: false });
    await screen.findByText("Conectado");
    screen.getByText(/aún no habilita los depósitos/);
    screen.getByRole("button", { name: "Continuar en Stripe" });
    screen.getByText("Tu tienda ofrece pago con tarjeta.");
  });

  it("a medias (pestaña cerrada): al entrar pregunta el estado real", async () => {
    api.fetchTenantStripeStatus.mockResolvedValue({ estado: "con_cuenta", chargesEnabled: false, payoutsEnabled: false });
    const { onCuenta } = pintar({ cuenta: true, chargesEnabled: false, payoutsEnabled: false });
    await waitFor(() => expect(onCuenta).toHaveBeenCalledWith({ cuenta: true, chargesEnabled: false, payoutsEnabled: false }));
    await screen.findByText("Pendiente");
  });

  it("una cuenta completa no se vuelve a consultar al entrar; la tarjeta se apaga con efectivo encendido", async () => {
    api.updateTenantSettings.mockResolvedValue({ aceptaTarjeta: false });
    const { onAceptaTarjeta } = pintar(LISTA);
    expect(api.fetchTenantStripeStatus).not.toHaveBeenCalled();
    fireEvent.click(interruptor());
    await waitFor(() => expect(onAceptaTarjeta).toHaveBeenCalledWith(false));
    expect(api.updateTenantSettings).toHaveBeenCalledWith("t", { aceptaTarjeta: false });
  });

  it("si la tarjeta es el único método no se puede apagar", () => {
    pintar(LISTA, { aceptaEfectivo: false });
    expect(interruptor().disabled).toBe(true);
  });
});
