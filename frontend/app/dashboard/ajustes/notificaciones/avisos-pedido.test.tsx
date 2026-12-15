import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AvisosPedidoSection from "./avisos-pedido-section";
import AlertaSinAviso, { AVISOS_CAMBIARON } from "../../_components/AlertaSinAviso";

let usuario = { rol: "DUENO", tenant: { tipoStorefront: "RETAIL_B2C" } };
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ user: usuario, token: "t" }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

const api = {
  fetchAvisoPedidoNuevo: vi.fn(),
  guardarAvisoPedidoNuevo: vi.fn(),
  conectarTelegram: vi.fn(),
  deleteNotificacionCanal: vi.fn(),
};
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchAvisoPedidoNuevo: () => api.fetchAvisoPedidoNuevo(),
  guardarAvisoPedidoNuevo: (_t: string, p: unknown) => api.guardarAvisoPedidoNuevo(p),
  conectarTelegram: () => api.conectarTelegram(),
  deleteNotificacionCanal: (_t: string, id: string) => api.deleteNotificacionCanal(id),
}));

const SIN_NADA = {
  aplica: true,
  algunCanal: false,
  correo: { activo: false, destino: "" },
  telegram: { activo: false, conectado: false, disponible: true, canalId: null },
};
const CONECTADO = { ...SIN_NADA, algunCanal: true, telegram: { activo: true, conectado: true, disponible: true, canalId: "c1" } };

beforeEach(() => {
  usuario = { rol: "DUENO", tenant: { tipoStorefront: "RETAIL_B2C" } };
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchAvisoPedidoNuevo.mockResolvedValue(SIN_NADA);
  api.guardarAvisoPedidoNuevo.mockResolvedValue(SIN_NADA);
  api.conectarTelegram.mockResolvedValue({ url: "https://t.me/aelika_bot?start=abc", venceEnSegundos: 900 });
  api.deleteNotificacionCanal.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const seccion = () => render(<AvisosPedidoSection token="t" correoCuenta="ana@b.mx" nombreNegocio="Pan" canales={[]} onChange={async () => {}} />);
const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar avisos" }));

describe("Ajustes · avisos de pedidos nuevos", () => {
  it("propone el correo de la cuenta sin encender nada ni guardar solo; exige al menos un canal", async () => {
    seccion();
    const campo = (await screen.findByLabelText(/Correo para avisos/)) as HTMLInputElement;
    expect(campo.value).toBe("ana@b.mx");
    expect(api.guardarAvisoPedidoNuevo).not.toHaveBeenCalled();
    guardar();
    screen.getByText("Elige al menos un aviso: deja el correo encendido o conecta Telegram.");
    fireEvent.click(screen.getByRole("switch", { name: "Avisarme por correo" }));
    guardar();
    await waitFor(() => expect(api.guardarAvisoPedidoNuevo).toHaveBeenCalledWith({ correo: true, correoDestino: "ana@b.mx", telegram: false }));
  });

  it("con el canal de correo apagado no se puede encender desde aquí", async () => {
    api.fetchAvisoPedidoNuevo.mockResolvedValue({ ...CONECTADO, correo: { activo: false, destino: "yo@x.mx", bloqueado: true } });
    seccion();
    await screen.findByText(/No lo encendemos desde aquí/);
    expect((screen.getByRole("switch", { name: "Avisarme por correo" }) as HTMLButtonElement).disabled).toBe(true);
    guardar();
    await waitFor(() => expect(api.guardarAvisoPedidoNuevo).toHaveBeenCalledWith({ correo: false, correoDestino: "yo@x.mx", telegram: true }));
  });

  it("conexión guiada: pasa a «Conectado» sin recargar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    seccion();
    fireEvent.click(await screen.findByRole("button", { name: "Conectar Telegram" }));
    await screen.findByLabelText("Enlace de conexión");
    api.fetchAvisoPedidoNuevo.mockResolvedValue(CONECTADO);
    await act(() => vi.advanceTimersByTimeAsync(3100));
    await screen.findByText("Conectado");
    screen.getByRole("button", { name: "Desconectar" });
  });
});

describe("Alerta del panel sin canal de aviso", () => {
  it("aparece cuando nada avisa, lleva a Notificaciones y se quita al corregirlo", async () => {
    render(<AlertaSinAviso />);
    await screen.findByText("No te estamos avisando de los pedidos nuevos.");
    expect(screen.getByRole("link", { name: "Activar avisos" }).getAttribute("href")).toBe("/dashboard/ajustes/notificaciones#canales");
    api.fetchAvisoPedidoNuevo.mockResolvedValue(CONECTADO);
    act(() => void window.dispatchEvent(new Event(AVISOS_CAMBIARON)));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Activar avisos" })).toBeNull());
  });

  it.each([
    ["GERENTE", "RETAIL_B2C"],
    ["DUENO", "RETAIL_B2B"],
    ["DUENO", "HOTEL"],
  ])("no se consulta ni se muestra para %s en %s", (rol, tipoStorefront) => {
    usuario = { rol, tenant: { tipoStorefront } };
    render(<AlertaSinAviso />);
    expect(api.fetchAvisoPedidoNuevo).not.toHaveBeenCalled();
  });
});
