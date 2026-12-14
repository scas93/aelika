import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReglasEntregaSection from "./reglas-entrega-section";
import HorarioEditor from "@/components/horario-editor";
import { horarioInicial } from "@/lib/reglas-venta";

const api = { fetchTenantSettings: vi.fn(), updateTenantSettings: vi.fn() };
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchTenantSettings: (t: string) => api.fetchTenantSettings(t),
  updateTenantSettings: (t: string, p: unknown) => api.updateTenantSettings(t, p),
}));

const lista = (etiqueta: string) => screen.getByLabelText(etiqueta) as HTMLSelectElement;
async function abrir(ajustes: Record<string, number>) {
  api.fetchTenantSettings.mockResolvedValue({
    anticipacionPickupMinutos: 0,
    anticipacionDomicilioMinutos: 0,
    diasMaxAgendarPickup: 0,
    diasMaxAgendarDomicilio: 0,
    ...ajustes,
  });
  render(<ReglasEntregaSection token="t" />);
  await screen.findByLabelText("Anticipación por pedido");
}
async function guardar() {
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(api.updateTenantSettings).toHaveBeenCalled());
  return api.updateTenantSettings.mock.calls[0][1];
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.updateTenantSettings.mockResolvedValue({});
});
afterEach(cleanup);

describe("Ajustes → reglas de entrega (recoger en tienda)", () => {
  it("un negocio con valores que el alta no ofrece los ve y los conserva al guardar", async () => {
    const antes = { anticipacionPickupMinutos: 45, anticipacionDomicilioMinutos: 90, diasMaxAgendarPickup: 3, diasMaxAgendarDomicilio: 2 };
    await abrir(antes);
    expect(lista("Anticipación por pedido").value).toBe("otra");
    expect(lista("Hasta cuánto en el futuro pueden pedir").value).toBe("otro");
    expect(await guardar()).toEqual(antes);
  });

  it("ofrece las mismas opciones que el alta", async () => {
    await abrir({ anticipacionPickupMinutos: 1440, diasMaxAgendarPickup: 7 });
    expect([...lista("Anticipación por pedido").options].map((o) => o.textContent)).toEqual(["Sin anticipación", "2 horas", "4 horas", "1 día", "2 días", "Otra"]);
    expect([...lista("Hasta cuánto en el futuro pueden pedir").options].map((o) => o.textContent)).toEqual(["7 días", "15 días", "30 días", "Otro número"]);
    fireEvent.change(lista("Anticipación por pedido"), { target: { value: "2880" } });
    fireEvent.change(lista("Hasta cuánto en el futuro pueden pedir"), { target: { value: "30" } });
    expect(await guardar()).toMatchObject({ anticipacionPickupMinutos: 2880, diasMaxAgendarPickup: 30 });
  });
});

describe("Ajustes → horario", () => {
  it("muestra el mismo error que el alta cuando el cierre no es después de la apertura", () => {
    const horario = { ...horarioInicial(), martes: { abierto: true, apertura: "18:00", cierre: "09:00" } };
    render(<HorarioEditor horario={horario} onChange={() => undefined} />);
    expect(screen.getByRole("alert").textContent).toBe("El cierre debe ser después de la apertura. Elige una hora posterior a las 18:00.");
  });
});
