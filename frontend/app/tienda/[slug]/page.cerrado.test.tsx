// Cerrado en este momento, la tienda deja programar el pedido; solo si no hay ningún horario muestra «Estamos cerrados».
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { PublicCatalog, PublicTenantInfo } from "@/lib/api";

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "demo" }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const catalogo = {
  promotions: [],
  categories: [
    {
      id: "c1",
      nombre: "Bebidas",
      products: [{ id: "pan", nombre: "Pan", descripcion: null, precio: "5", fotoUrl: null, disponible: true, modifierGroups: [] }],
    },
  ],
} as unknown as PublicCatalog;

const fetchPublicTenant = vi.fn();
const createPublicOrder = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchPublicTenant,
  fetchPublicCatalog: vi.fn().mockImplementation(async () => catalogo),
  createPublicOrder,
  fetchPublicPuntosEnvio: vi.fn().mockResolvedValue([]),
}));

const { default: TiendaPage } = await import("./page");

const SEMANA = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
const tenant = (abre: string[], extra: Record<string, unknown> = {}) =>
  ({
    nombre: "Demo",
    tipoStorefront: "RETAIL_B2C",
    logoUrl: null,
    horarioAtencion: Object.fromEntries(
      SEMANA.map((d) => [d, abre.includes(d) ? { abierto: true, apertura: "09:00", cierre: "18:00" } : { abierto: false, apertura: null, cierre: null }]),
    ),
    ubicacion: null,
    abierto: false,
    facturacionModo: "DESACTIVADO",
    aceptaTarjeta: false,
    diasMaxAgendarPickup: 7,
    anticipacionPickupMinutos: 0,
    ...extra,
  }) as unknown as PublicTenantInfo;

async function abrirCarrito() {
  fireEvent.click((await screen.findAllByLabelText("Agregar"))[0]);
  fireEvent.click(screen.getByRole("button", { name: /artículo/ }));
}

beforeEach(() => {
  createPublicOrder.mockReset();
  createPublicOrder.mockResolvedValue({ metodoPago: "EFECTIVO", items: [], total: "5", descuentoTotal: "0", folio: "1" });
  // Miércoles 7 de octubre de 2026, 20:00 en México: ya cerró.
  vi.useFakeTimers({ now: new Date("2026-10-08T02:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Tienda cerrada en este momento", () => {
  it("avisa, deja programar y manda un día y hora dentro del horario", async () => {
    fetchPublicTenant.mockResolvedValue(tenant(SEMANA));
    render(<TiendaPage />);
    await abrirCarrito();
    await screen.findByText("Estamos cerrados ahora. Puedes dejar tu pedido programado.");
    fireEvent.click(screen.getByRole("button", { name: /^Continuar \(/ }));
    fireEvent.change(await screen.findByPlaceholderText("Tu nombre"), { target: { value: "Ana" } });
    fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "5512345678" } });
    fireEvent.click(screen.getByRole("button", { name: /^Continuar$/ }));
    await waitFor(() => expect(document.body.textContent).toContain("Hora de recogida"));
    expect(document.body.textContent).not.toContain("Pasar a recoger en");
    fireEvent.click(screen.getByRole("button", { name: /^Continuar$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Confirmar|Hacer pedido|Pedir/ }));
    await waitFor(() => expect(createPublicOrder).toHaveBeenCalled());
    expect(createPublicOrder.mock.calls[0][1]).toMatchObject({ horaRecogidaTipo: "HORA_ESPECIFICA", fechaEntrega: "2026-10-08", horaRecogida: "09:00" });
  });

  it("sin ningún horario posible sigue mostrando «Estamos cerrados»", async () => {
    // Solo abre miércoles y el negocio no deja agendar más allá del primer día.
    fetchPublicTenant.mockResolvedValue(tenant(["miercoles"], { diasMaxAgendarPickup: 0 }));
    render(<TiendaPage />);
    await abrirCarrito();
    await screen.findByText("Estamos cerrados");
  });

  it("cerrada por horario y con mañana marcado como día cerrado: ofrece la siguiente fecha abierta", async () => {
    fetchPublicTenant.mockResolvedValue(tenant(SEMANA, { diasCerrados: [{ fecha: "2026-10-08", nota: "Festivo" }] }));
    render(<TiendaPage />);
    await abrirCarrito();
    fireEvent.click(screen.getByRole("button", { name: /^Continuar \(/ }));
    fireEvent.change(await screen.findByPlaceholderText("Tu nombre"), { target: { value: "Ana" } });
    fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "5512345678" } });
    fireEvent.click(screen.getByRole("button", { name: /^Continuar$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Continuar$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Confirmar|Hacer pedido|Pedir/ }));
    await waitFor(() => expect(createPublicOrder).toHaveBeenCalled());
    expect(createPublicOrder.mock.calls[0][1]).toMatchObject({ fechaEntrega: "2026-10-09" });
  });

  it("si hoy es día cerrado, no se puede programar nada", async () => {
    fetchPublicTenant.mockResolvedValue(tenant(SEMANA, { diaCerradoHoy: { fecha: "2026-10-07", nota: "Festivo" } }));
    render(<TiendaPage />);
    await abrirCarrito();
    await screen.findByText("Estamos cerrados");
    expect(screen.queryByText(/dejar tu pedido programado/)).toBeNull();
  });
});
