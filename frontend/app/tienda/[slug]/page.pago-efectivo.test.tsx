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
const fetchPublicCatalog = vi.fn();
const createPublicOrder = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    fetchPublicTenant,
    fetchPublicCatalog,
    createPublicOrder,
    fetchPublicPuntosEnvio: vi.fn().mockResolvedValue([]),
  };
});

const { default: TiendaPage } = await import("./page");
const { ApiError } = await import("@/lib/api");

function tenant(extra: Record<string, unknown>) {
  return {
    nombre: "Demo",
    tipoStorefront: "RETAIL_B2C",
    logoUrl: null,
    horarioAtencion: Object.fromEntries(
      ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"].map((d) => [d, { abierto: true, apertura: "00:00", cierre: "23:59" }]),
    ),
    ubicacion: null,
    abierto: true,
    facturacionModo: "DESACTIVADO",
    aceptaTarjeta: true,
    ...extra,
  } as unknown as PublicTenantInfo;
}

/** Lleva el checkout hasta el paso de pago con 1 pan ($5) × `unidades`. */
async function irAlPago(unidades = 1) {
  fireEvent.click((await screen.findAllByLabelText("Agregar"))[0]);
  for (let i = 1; i < unidades; i++) fireEvent.click(screen.getAllByLabelText("Agregar uno")[0]);
  fireEvent.click(screen.getByRole("button", { name: /artículo/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Continuar \(/ }));
  fireEvent.change(await screen.findByPlaceholderText("Tu nombre"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "5512345678" } });
  fireEvent.click(screen.getByRole("button", { name: /^Continuar$/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Continuar$/ }));
  await screen.findByText("Método de pago");
}

describe("Tienda: pago en efectivo apagable", () => {
  beforeEach(() => {
    fetchPublicCatalog.mockResolvedValue(catalogo);
    createPublicOrder.mockReset();
  });
  afterEach(cleanup);

  it("encendido (o backend anterior sin el campo): se ofrecen efectivo y tarjeta", async () => {
    fetchPublicTenant.mockResolvedValue(tenant({}));
    render(<TiendaPage />);
    await irAlPago(4);
    expect(screen.getByRole("button", { name: /Pagar al recoger/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Tarjeta/ })).toBeTruthy();
  });

  it("apagado: no existe la opción de efectivo, Tarjeta va preseleccionada y se envía TARJETA", async () => {
    fetchPublicTenant.mockResolvedValue(tenant({ aceptaEfectivo: false, minimoTarjeta: 10 }));
    createPublicOrder.mockResolvedValue({ metodoPago: "TARJETA", clientSecret: null, items: [], total: "20", descuentoTotal: "0", folio: "1" });
    render(<TiendaPage />);
    await irAlPago(4);
    expect(screen.queryByRole("button", { name: /Pagar al recoger|Pagar al recibir/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    await waitFor(() => expect(createPublicOrder).toHaveBeenCalled());
    expect(createPublicOrder.mock.calls[0][1].metodoPago).toBe("TARJETA");
  });

  it("apagado y total bajo el mínimo: avisa el mínimo y no deja confirmar", async () => {
    fetchPublicTenant.mockResolvedValue(tenant({ aceptaEfectivo: false, minimoTarjeta: 10 }));
    render(<TiendaPage />);
    await irAlPago(1); // $5 < $10
    expect(screen.getByText(/monto mínimo es \$10\.00/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Continuar al pago/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(createPublicOrder).not.toHaveBeenCalled();
  });

  it("efectivo encendido y total bajo el mínimo: sin aviso (el efectivo no tiene mínimo)", async () => {
    fetchPublicTenant.mockResolvedValue(tenant({ aceptaEfectivo: true, minimoTarjeta: 10 }));
    render(<TiendaPage />);
    await irAlPago(1);
    expect(screen.queryByText(/monto mínimo/)).toBeNull();
  });

  it("apagado y sin Stripe: avisa que no se puede pagar y bloquea confirmar", async () => {
    fetchPublicTenant.mockResolvedValue(tenant({ aceptaEfectivo: false, aceptaTarjeta: false }));
    render(<TiendaPage />);
    await irAlPago(4);
    expect(screen.getByText(/no puede recibir pagos/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Continuar al pago/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("el negocio apaga el efectivo con el checkout abierto: el servidor responde con código, se refresca y el carrito sigue", async () => {
    fetchPublicTenant.mockResolvedValue(tenant({ aceptaEfectivo: true }));
    createPublicOrder.mockRejectedValueOnce(new ApiError("Este negocio ya no acepta pago en efectivo", 409, "EFECTIVO_NO_DISPONIBLE"));
    render(<TiendaPage />);
    await irAlPago(4);
    fetchPublicTenant.mockResolvedValue(tenant({ aceptaEfectivo: false }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar pedido/ }));
    expect(await screen.findByText("Este negocio ya no acepta pago en efectivo")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Pagar al recoger/ })).toBeNull());
    expect(screen.getByRole("button", { name: /Continuar al pago/ })).toBeTruthy();
  });
});
