import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FilaDePago, ListaDePagos } from "@/lib/api";

vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { rol: "DUENO" } }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
const listar = vi.fn();
const reembolsar = vi.fn();
const anular = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchPagosGimnasio: (...a: unknown[]) => listar(...a),
  reembolsarPagoGimnasio: (...a: unknown[]) => reembolsar(...a),
  anularCompra: (...a: unknown[]) => anular(...a),
}));

const { default: PagosPage } = await import("./page");

const fila = (extra: Partial<FilaDePago> = {}): FilaDePago => ({
  id: "p1",
  socio: { id: "s1", nombre: "ZZ Ana", telefono: "5500000001" },
  paquete: "8 Clases",
  monto: "600.00",
  reembolsado: "0.00",
  fecha: "2026-12-20",
  hora: "10:05",
  estado: "PAGADO",
  metodo: "TARJETA",
  confirmadaPor: null,
  compraId: "c1",
  paqueteActivo: true,
  accion: "REEMBOLSAR",
  notas: [],
  aviso: null,
  ...extra,
});
const lista = (filas: FilaDePago[]): ListaDePagos => ({
  desde: "2026-12-01",
  hasta: "2026-12-22",
  pagina: 1,
  porPagina: 50,
  total: filas.length,
  totales: { cobrado: "600.00", reembolsado: "0.00", perdidoEnDisputas: "0.00", neto: "600.00" },
  filas,
});

describe("Pagos del gimnasio", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.clearAllMocks();
    listar.mockResolvedValue(lista([fila()]));
  });

  it("muestra los totales y reembolsa solo con motivo y confirmación", async () => {
    reembolsar.mockResolvedValue({ estado: "REEMBOLSADO", mensaje: "Reembolso hecho y paquete anulado." });
    render(<PagosPage />);
    await screen.findAllByText("ZZ Ana");
    expect(screen.getByText("Neto")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "Reembolsar" })[0]);
    const enviar = screen.getByRole("button", { name: /Reembolsar \$600/ });
    fireEvent.click(enviar);
    expect(screen.getByText("Escribe el motivo.")).toBeTruthy();
    expect(screen.getByText("Marca la casilla para confirmar.")).toBeTruthy();
    expect(reembolsar).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("textbox", { name: /Motivo/ }), { target: { value: " Lesión " } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(enviar);
    fireEvent.click(enviar);
    await screen.findByText("Reembolso hecho y paquete anulado.");
    expect(reembolsar).toHaveBeenCalledTimes(1);
    expect(reembolsar).toHaveBeenCalledWith("t", "p1", "Lesión");
  });

  it("si Stripe rechaza, el mensaje se queda en el modal", async () => {
    const { ApiError } = await import("@/lib/api");
    reembolsar.mockRejectedValue(new ApiError("Stripe rechazó el reembolso y el paquete no cambió.", 409));
    render(<PagosPage />);
    await screen.findAllByText("ZZ Ana");
    fireEvent.click(screen.getAllByRole("button", { name: "Reembolsar" })[0]);
    fireEvent.change(screen.getByRole("textbox", { name: /Motivo/ }), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Reembolsar \$600/ }));
    await screen.findByText("Stripe rechazó el reembolso y el paquete no cambió.");
  });

  it("En recepción pide ese canal y marca anulado con el mismo camino de «Anular»", async () => {
    listar.mockImplementation((_t: string, f: { canal: string }) =>
      Promise.resolve(lista(f.canal === "RECEPCION" ? [fila({ id: "c9", metodo: "EFECTIVO", accion: "ANULAR", confirmadaPor: "ZZ Operador", compraId: "c9" })] : [])),
    );
    anular.mockResolvedValue({ ok: true });
    render(<PagosPage />);
    await screen.findByText("No hay pagos con estos filtros.");
    fireEvent.click(screen.getByRole("button", { name: "En recepción" }));
    await screen.findByText(/Confirmó ZZ Operador/);
    fireEvent.click(screen.getAllByRole("button", { name: "Marcar anulado" })[0]);
    fireEvent.change(screen.getByRole("textbox", { name: /Motivo/ }), { target: { value: "Devuelto en efectivo" } });
    fireEvent.click(screen.getByRole("button", { name: "Anular compra" }));
    await waitFor(() => expect(anular).toHaveBeenCalledWith("t", "c9", "Devuelto en efectivo"));
    expect(reembolsar).not.toHaveBeenCalled();
  });

  it("un reembolso hecho fuera de Aelika avisa y ofrece anular el paquete", async () => {
    listar.mockResolvedValue(lista([fila({ estado: "REEMBOLSADO_FUERA", accion: "ANULAR", aviso: "El paquete sigue activo; anúlalo si corresponde." })]));
    render(<PagosPage />);
    await screen.findByText("El paquete sigue activo; anúlalo si corresponde.");
    expect(screen.getAllByText("Reembolsado fuera de Aelika").length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Anular paquete" })[0]);
    expect(within(screen.getByRole("heading", { name: "Anular paquete" }).closest("div")!.parentElement!).getByText(/No se hace ningún reembolso/)).toBeTruthy();
  });

  it("las disputas perdidas van aparte, por recuperar, con la explicación", async () => {
    listar.mockResolvedValue({ ...lista([fila({ estado: "DISPUTA_PERDIDA", accion: "ANULAR" })]), totales: { cobrado: "600.00", reembolsado: "0.00", perdidoEnDisputas: "600.00", neto: "600.00" } });
    render(<PagosPage />);
    await screen.findByText("Disputas perdidas: por recuperar");
    expect(screen.getByText(/Aelika recupera ese monto según los términos del servicio/)).toBeTruthy();
  });
});
