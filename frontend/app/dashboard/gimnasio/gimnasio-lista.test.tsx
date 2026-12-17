import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "@/lib/api";
import type { ClaseGimnasio, ListaDeClase, Role } from "@/lib/api";
import { tiempoRestante } from "./modelo";
import ListaPage from "./lista/[id]/page";
import AgregarPersona from "./lista/[id]/agregar-persona";
import BotonLista from "./boton-lista";

let rol: Role = "OPERADOR";
const push = vi.fn();
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { id: "u", rol, tenant: { tipoStorefront: "GIMNASIO" } } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useParams: () => ({ id: "k1" }), usePathname: () => "/dashboard/gimnasio/lista/k1" }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fetchListaDeClase: vi.fn(),
  marcarAsistencia: vi.fn(async () => ({})),
  cerrarListaDeClase: vi.fn(async () => ({ cerrada: true, sinMarcar: 1 })),
  reabrirListaDeClase: vi.fn(async () => ({ reabierta: true })),
  agregarALista: vi.fn(),
  quitarDeLista: vi.fn(async () => ({ quitada: true })),
  fetchSocios: vi.fn(),
  fetchPaquetesVendibles: vi.fn(async () => []),
}));

beforeEach(() => {
  vi.clearAllMocks();
  rol = "OPERADOR";
});
afterEach(cleanup);

const persona = (extra = {}) => ({ id: "r1", socioId: "s1", nombre: "Ana Pérez", telefono: "5512345678", paquete: "Paquete 8 clases", asistencia: null, marcadaPor: null, agregadaEnRecepcion: false, ...extra });
const lista = (extra: Partial<ListaDeClase> = {}): ListaDeClase => ({
  clase: { id: "k1", disciplina: "TRX", instructor: "Diego", fecha: "2026-12-17", hora: "18:00", horaFin: "18:50", cupo: 10, ocupados: 2, cancelada: false },
  estado: "ABIERTA",
  cerradaA: null,
  conteo: { total: 2, asistieron: 0, noAsistieron: 0, sinMarcar: 2 },
  personas: [persona(), persona({ id: "r2", socioId: "s2", nombre: "Beto Ruiz", agregadaEnRecepcion: true })],
  ...extra,
});
const abrir = async (l = lista()) => {
  vi.mocked(api.fetchListaDeClase).mockResolvedValue(l);
  render(<ListaPage />);
  await screen.findByText(/Resumen/);
};
const sinTipo = () => [...document.querySelectorAll("form button:not([type])")].map((b) => b.textContent);

describe("Pase de lista", () => {
  it("marcar Asistió y No asistió llama a la API; tocar la marca activa la quita", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Asistió: Ana Pérez" }));
    await waitFor(() => expect(api.marcarAsistencia).toHaveBeenCalledWith("t", "r1", "ASISTIO"));
    fireEvent.click(screen.getByRole("button", { name: "No asistió: Beto Ruiz" }));
    await waitFor(() => expect(api.marcarAsistencia).toHaveBeenCalledWith("t", "r2", "NO_ASISTIO"));
    vi.mocked(api.fetchListaDeClase).mockResolvedValue(lista({ personas: [persona({ asistencia: "ASISTIO", marcadaPor: "PERSONA" }), persona({ id: "r2", nombre: "Beto Ruiz" })] }));
    fireEvent.click(screen.getByRole("button", { name: "No asistió: Ana Pérez" }));
    await waitFor(() => expect(api.marcarAsistencia).toHaveBeenCalledTimes(3));
    fireEvent.click(await screen.findByRole("button", { name: "Asistió: Ana Pérez", pressed: true }));
    await waitFor(() => expect(api.marcarAsistencia).toHaveBeenLastCalledWith("t", "r1", null));
    expect(sinTipo()).toEqual([]);
  });

  it("Cerrar lista dice cuántas personas quedarán como No asistió y «Seguir marcando» no cierra", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar lista" }));
    expect(await screen.findByText(/2 personas sin marcar quedarán como No asistió/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Seguir marcando" }));
    expect(api.cerrarListaDeClase).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar lista" }));
    const botones = screen.getAllByRole("button", { name: "Cerrar lista" });
    fireEvent.click(botones[botones.length - 1]);
    await waitFor(() => expect(api.cerrarListaDeClase).toHaveBeenCalledWith("t", "k1"));
  });

  it("lista cerrada: solo lectura y Reabrir lista", async () => {
    await abrir(lista({ estado: "CERRADA", cerradaA: "2026-12-18T00:52:00.000Z", conteo: { total: 2, asistieron: 1, noAsistieron: 1, sinMarcar: 0 }, personas: [persona({ asistencia: "ASISTIO", marcadaPor: "PERSONA" }), persona({ id: "r2", nombre: "Beto Ruiz", asistencia: "NO_ASISTIO", marcadaPor: "SISTEMA" })] }));
    expect(screen.getByText(/Esta lista ya está cerrada/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Asistió: Ana Pérez" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Agregar persona" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reabrir lista" }));
    await waitFor(() => expect(api.reabrirListaDeClase).toHaveBeenCalledWith("t", "k1"));
  });

  it("solo a quien se agregó en recepción se le puede quitar; el Operador no ve «Editar clase»", async () => {
    await abrir();
    expect(screen.queryByRole("button", { name: "Quitar a Ana Pérez" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Quitar a Beto Ruiz" }));
    await waitFor(() => expect(api.quitarDeLista).toHaveBeenCalledWith("t", "r2"));
    expect(screen.queryByRole("link", { name: "Editar clase" })).toBeNull();
  });

  it("Gerente ve «Editar clase» y vuelve a Clases", async () => {
    rol = "GERENTE";
    await abrir();
    expect(screen.getByRole("link", { name: "Editar clase" })).toBeTruthy();
    expect(screen.getByText("Volver a Clases")).toBeTruthy();
  });

  it("antes de abrir, la lista no deja marcar", async () => {
    vi.mocked(api.fetchListaDeClase).mockResolvedValue(lista({ estado: "NO_ABIERTA" }));
    render(<ListaPage />);
    expect(await screen.findByText(/Se abre 1 hora antes/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Asistió: Ana Pérez" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Agregar persona", () => {
  const socio = { id: "s9", nombre: "Carla Díaz", telefono: "5599999999", estado: "ACTIVO", paquete: { id: "p", nombre: "Paquete 12 clases", clasesRestantes: 8, ilimitado: false, venceEl: "2027-01-01" } };

  it("busca, agrega y muestra el motivo si la API rechaza", async () => {
    vi.mocked(api.fetchSocios).mockResolvedValue({ total: 1, pagina: 1, porPagina: 20, paginas: 1, socios: [socio] } as never);
    vi.mocked(api.agregarALista).mockRejectedValueOnce(new api.ApiError("No le quedan clases en su paquete.", 409));
    const onAgregada = vi.fn();
    render(<AgregarPersona claseId="k1" onClose={() => undefined} onAgregada={onAgregada} onRegistrarCompra={() => undefined} />);
    fireEvent.change(screen.getByPlaceholderText("Busca por nombre o teléfono"), { target: { value: "Carla" } });
    fireEvent.click(await screen.findByRole("button", { name: "Agregar a Carla Díaz" }, { timeout: 2000 }));
    expect(await screen.findByText("No le quedan clases en su paquete.")).toBeTruthy();
    expect(onAgregada).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Agregar a Carla Díaz" }));
    await waitFor(() => expect(onAgregada).toHaveBeenCalled());
    expect(await screen.findByText(/Se le descontó una clase/)).toBeTruthy();
  });
});

describe("Botón de lista en Hoy y Clases", () => {
  const c = (lista: ClaseGimnasio["lista"]) => ({ id: "k1", disciplina: "TRX", hora: "18:00", lista });
  it("abierta: «Tomar lista»; cerrada: «Lista cerrada» y «Ver lista»; antes de abrir: nada", () => {
    const { unmount } = render(<BotonLista clase={c("ABIERTA")} />);
    fireEvent.click(screen.getByRole("button", { name: "Tomar lista de TRX de las 18:00" }));
    expect(push).toHaveBeenCalledWith("/dashboard/gimnasio/lista/k1");
    unmount();
    const r2 = render(<BotonLista clase={c("CERRADA")} />);
    expect(screen.getByText("Lista cerrada")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Ver lista/ })).toBeTruthy();
    r2.unmount();
    const r3 = render(<BotonLista clase={c("NO_ABIERTA")} />);
    expect(r3.container.textContent).toBe("");
  });
});

describe("tiempoRestante", () => {
  const ahora = new Date("2026-12-17T16:00:00Z");
  const en = (min: number) => new Date(ahora.getTime() + min * 60_000).toISOString();
  it("dice el tiempo real que falta, no el límite del gimnasio", () => {
    expect(tiempoRestante(en(7 * 1440), ahora)).toBe("7 días");
    expect(tiempoRestante(en(1440 + 240), ahora)).toBe("1 día 4 h");
    expect(tiempoRestante(en(320), ahora)).toBe("5 h 20 min");
    expect(tiempoRestante(en(40), ahora)).toBe("40 min");
    expect(tiempoRestante(en(0), ahora)).toBe("menos de 1 min");
  });
});
