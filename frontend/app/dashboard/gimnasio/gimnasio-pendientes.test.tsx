import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import * as api from "@/lib/api";
import type { Role, SolicitudPanel } from "@/lib/api";
import { esRutaDePanelGimnasio } from "@/lib/tipos-negocio";
import { getNavItems } from "../nav-items";
import PendientesPage from "./pendientes/page";
import RegistrarCompra from "./socios/registrar-compra";

const rol: Role = "OPERADOR";
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { rol, tenant: { tipoStorefront: "GIMNASIO" } } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/dashboard/gimnasio/pendientes" }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fetchSolicitudes: vi.fn(),
  fetchSolicitudesResumen: vi.fn(),
  confirmarSolicitud: vi.fn(),
  descartarSolicitud: vi.fn(),
  fetchPaquetesVendibles: vi.fn(),
  registrarCompra: vi.fn(),
}));

const socio = { id: "s1", nombre: "Ana Pérez", telefono: "5512345678" };
const solicitud: SolicitudPanel = {
  id: "q1", paqueteId: "p1", paquete: "Paquete 8", precio: "890.00", clases: 8, vigenciaDias: 30, pidioEl: "2026-12-14",
  pagarAntesDel: "2026-12-16", socio, caduca: "MANANA", seActiva: "HOY", impedimento: null,
};

beforeEach(() => {
  vi.mocked(api.fetchSolicitudes).mockResolvedValue([solicitud]);
  vi.mocked(api.fetchPaquetesVendibles).mockResolvedValue([
    { id: "p1", nombre: "Paquete 8", clases: 8, precio: "999.00", vigenciaDias: 30 },
    { id: "p2", nombre: "Paquete 12", clases: 12, precio: "1190.00", vigenciaDias: 30 },
  ]);
  vi.mocked(api.confirmarSolicitud).mockResolvedValue({ socio, compra: { paquete: "Paquete 8", estado: "CONFIRMADA" } as never });
  vi.mocked(api.descartarSolicitud).mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Pendientes de pago", () => {
  it("está en el menú de los tres roles y es ruta del panel del gimnasio", () => {
    for (const r of ["OPERADOR", "GERENTE", "DUENO"] as const)
      expect(getNavItems(r, "GIMNASIO").map((i) => i.label)).toContain("Pendientes");
    expect(getNavItems("DUENO", "RETAIL_B2C").map((i) => i.label)).not.toContain("Pendientes");
    expect(esRutaDePanelGimnasio("/dashboard/gimnasio/pendientes")).toBe(true);
  });

  it("confirmar pide una segunda confirmación y un doble clic confirma una vez", async () => {
    render(<PendientesPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Confirmar pago de Ana Pérez" }))[0]);
    expect(api.confirmarSolicitud).not.toHaveBeenCalled();
    const ok = screen.getByRole("button", { name: "Confirmar pago recibido" });
    fireEvent.click(ok);
    fireEvent.click(ok);
    await waitFor(() => expect(screen.getByText(/ya está activo/)).toBeTruthy());
    expect(api.confirmarSolicitud).toHaveBeenCalledTimes(1);
  });

  it("descartar manda el motivo opcional", async () => {
    render(<PendientesPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Descartar la solicitud de Ana Pérez" }))[0]);
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: " No vino " } });
    fireEvent.click(screen.getByRole("button", { name: "Descartar solicitud" }));
    await waitFor(() => expect(api.descartarSolicitud).toHaveBeenCalledWith("t", "q1", "No vino"));
  });

  it("si ya no se puede confirmar, dice por qué y solo deja descartar", async () => {
    vi.mocked(api.fetchSolicitudes).mockResolvedValue([{ ...solicitud, seActiva: null, impedimento: "Ya tiene un paquete activo y otro en cola." }]);
    render(<PendientesPage />);
    expect((await screen.findAllByText("Ya tiene un paquete activo y otro en cola.")).length).toBeGreaterThan(0);
    for (const b of screen.getAllByRole("button", { name: "Confirmar pago de Ana Pérez" })) expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Registrar compra con una solicitud pendiente", () => {
  it("la muestra, ofrece confirmarla y, al vender el mismo paquete, usa su precio y la manda", async () => {
    vi.mocked(api.registrarCompra).mockResolvedValue({
      socio, compra: { paquete: "Paquete 8", empiezaComoMaximoEl: null } as never, enCola: false, reutilizada: false,
    });
    render(<RegistrarCompra socioInicial={socio} onClose={() => undefined} onRegistrada={() => undefined} />);
    const nota = (await screen.findByText("Ana Pérez tiene una solicitud pendiente")).closest("[role='status']") as HTMLElement;
    expect(within(nota).getByRole("button", { name: "Confirmar esta solicitud" })).toBeTruthy();
    fireEvent.click(await screen.findByRole("radio", { name: /Paquete 8/ }));
    expect(screen.getByText(/paga \$890\.00 en efectivo/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago recibido" }));
    await waitFor(() => expect(api.registrarCompra).toHaveBeenCalled());
    expect(vi.mocked(api.registrarCompra).mock.calls[0][1]).toMatchObject({ socioId: "s1", paqueteId: "p1", solicitudId: "q1" });
  });
});
