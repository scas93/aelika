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
      products: [{ id: "pan", nombre: "Pan", descripcion: null, precio: "20", fotoUrl: null, disponible: true, modifierGroups: [] }],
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
      ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"].map((d) => [
        d,
        { abierto: true, apertura: "00:00", cierre: "23:59" },
      ]),
    ),
    ubicacion: null,
    abierto: true,
    facturacionModo: "DESACTIVADO",
    aceptaTarjeta: false,
    diaCerradoHoy: null,
    diasCerrados: [],
    ...extra,
  } as unknown as PublicTenantInfo;
}

async function abrirCarrito() {
  fireEvent.click((await screen.findAllByLabelText("Agregar"))[0]);
  fireEvent.click(screen.getByRole("button", { name: /artículo/ }));
}

describe("Tienda: días cerrados", () => {
  beforeEach(() => {
    fetchPublicCatalog.mockResolvedValue(catalogo);
    createPublicOrder.mockReset();
  });
  afterEach(cleanup);

  it("hoy cerrado: la tienda lo dice con la nota y el checkout no deja pedir", async () => {
    fetchPublicTenant.mockResolvedValue(tenant({ abierto: false, diaCerradoHoy: { fecha: "2026-12-25", nota: "Navidad" } }));
    render(<TiendaPage />);
    expect(await screen.findByText("Hoy estamos cerrados · Navidad")).toBeTruthy();
    await abrirCarrito();
    expect(await screen.findByText(/Hoy no abrimos \(Navidad\)/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Continuar/ })).toBeNull();
  });

  it("la fecha se cierra con el checkout abierto: muestra el mensaje y regresa a «Entrega»", async () => {
    const mensaje = "El viernes 25 de diciembre estamos cerrados (Navidad). Elige otra fecha.";
    fetchPublicTenant.mockResolvedValue(tenant({}));
    createPublicOrder.mockRejectedValueOnce(new ApiError(mensaje, 409, "DIA_CERRADO"));
    render(<TiendaPage />);
    await abrirCarrito();
    fireEvent.click(await screen.findByRole("button", { name: /^Continuar \(/ }));
    fireEvent.change(await screen.findByPlaceholderText("Tu nombre"), { target: { value: "Ana" } });
    fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "5512345678" } });
    fireEvent.click(screen.getByRole("button", { name: /^Continuar$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Continuar$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Confirmar pedido/ }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", mensaje);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Confirmar pedido/ })).toBeNull());
    expect(createPublicOrder).toHaveBeenCalledTimes(1);
  });
});
