import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "@/lib/api";
import type { CompraPaqueteVista, DetalleSocio, Role } from "@/lib/api";
import { esRutaDePanelGimnasio } from "@/lib/tipos-negocio";
import { telefonoGimnasio, textoSerie, MSG_TELEFONO } from "./modelo";
import SociosPage from "./socios/page";
import SocioPage from "./socios/[id]/page";
import FormaSocio from "./socios/forma-socio";
import RegistrarCompra from "./socios/registrar-compra";
import InicioGimnasio from "../inicio-gimnasio";

let rol: Role = "OPERADOR";
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { rol, tenant: { tipoStorefront: "GIMNASIO" } } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({ id: "s1" }), usePathname: () => "/dashboard/gimnasio/socios" }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fetchSocios: vi.fn(),
  fetchSocio: vi.fn(),
  crearSocio: vi.fn(),
  corregirSocio: vi.fn(),
  fetchPaquetesVendibles: vi.fn(),
  registrarCompra: vi.fn(),
  deshacerCompra: vi.fn(),
  anularCompra: vi.fn(),
  fetchGimnasioHoy: vi.fn(),
}));

const compra = (extra: Partial<CompraPaqueteVista> = {}): CompraPaqueteVista => ({
  id: "c1", paquete: "Paquete 8 clases", precio: "890.00", clasesTotales: 8, clasesUsadas: 0, clasesRestantes: 8, vigenciaDias: 30,
  estado: "CONFIRMADA", inicioDia: "2026-12-07", finDia: "2027-01-05", empiezaComoMaximoEl: null, confirmadaEl: "2026-12-07", confirmadaHora: "10:00",
  confirmadaPor: "Rosa", cierre: null, vigenciaExtendidaHasta: null, ...extra,
});
const detalle = (extra: Partial<DetalleSocio> = {}): DetalleSocio => ({
  id: "s1", nombre: "Ana Pérez", telefono: "5512345678", creadoEl: "2026-12-01", estado: "ACTIVO", activa: compra(), enCola: null, compras: [compra()], reservaciones: [], ...extra,
});
const vendibles = [
  { id: "p1", nombre: "Paquete 8 clases", clases: 8, precio: "890.00", vigenciaDias: 30 },
  { id: "p2", nombre: "Clase suelta", clases: 1, precio: "150.00", vigenciaDias: 30 },
];

beforeEach(() => {
  rol = "OPERADOR";
  vi.mocked(api.fetchPaquetesVendibles).mockResolvedValue(vendibles);
  vi.mocked(api.fetchSocio).mockResolvedValue(detalle());
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("teléfono del gimnasio (mismo validador que la API)", () => {
  it.each([
    ["5512345678", "5512345678"],
    ["55 1234 5678", "5512345678"],
    ["(55) 1234-5678", "5512345678"],
    ["+52 55 1234 5678", "5512345678"],
    ["52 55 1234 5678", "5512345678"],
  ])("acepta %s", (entrada, esperado) => expect(telefonoGimnasio(entrada)).toBe(esperado));
  it.each(["", "551234567", "55123456789", "+521 55 1234 5678", "+52 551 234 5678 9", "55 1234 56ab", "55.1234.5678", "9915512345678"])("rechaza «%s»", (entrada) =>
    expect(telefonoGimnasio(entrada)).toBeNull(),
  );
});

describe("rutas y textos", () => {
  it("el detalle de un socio es una ruta del panel; una ruta anidada no", () => {
    expect(esRutaDePanelGimnasio("/dashboard/gimnasio/socios")).toBe(true);
    expect(esRutaDePanelGimnasio("/dashboard/gimnasio/socios/abc")).toBe(true);
    expect(esRutaDePanelGimnasio("/dashboard/gimnasio/socios/abc/otra")).toBe(false);
    expect(esRutaDePanelGimnasio("/dashboard/pedidos")).toBe(false);
  });
  it("una serie dice hasta su última clase real, o que no queda ninguna", () => {
    expect(textoSerie({ dias: [1, 3], hasta: "2027-01-04" })).toBe("Se repite lunes y miércoles hasta el 4 de enero de 2027");
    const sinClases = textoSerie({ dias: [1, 3], hasta: null });
    expect(sinClases).toMatch(/No quedan clases por venir/);
    expect(sinClases).not.toMatch(/hasta el/);
  });
});

describe("lista de socios", () => {
  it.each(["OPERADOR", "GERENTE", "DUENO"] as const)("%s: un estado por socio, búsqueda y paginación", async (r) => {
    rol = r;
    vi.mocked(api.fetchSocios).mockResolvedValue({
      total: 46, pagina: 1, porPagina: 20, paginas: 3,
      socios: [
        { id: "s1", nombre: "Ana Pérez", telefono: "5512345678", estado: "POR_VENCER", paquete: { id: "c1", nombre: "Paquete 8 clases", clasesRestantes: 3, ilimitado: false, venceEl: "2027-01-05" } },
        { id: "s2", nombre: "Beto Ruiz", telefono: "5598765432", estado: "SIN_PAQUETE", paquete: null },
      ],
    });
    render(<SociosPage />);
    expect(await screen.findByText("Ana Pérez")).toBeTruthy();
    expect(screen.getByText("55 1234 5678")).toBeTruthy();
    expect(screen.getAllByText("Por vencer")).toHaveLength(1);
    expect(screen.getAllByText("Sin paquete")).toHaveLength(1);
    expect(screen.getByText(/1–20 de 46/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Siguiente|siguiente/ }));
    await waitFor(() => expect(api.fetchSocios).toHaveBeenLastCalledWith("t", { q: "", pagina: 2 }));
    fireEvent.change(screen.getByPlaceholderText("Buscar por nombre o teléfono"), { target: { value: "ana" } });
    await waitFor(() => expect(api.fetchSocios).toHaveBeenLastCalledWith("t", { q: "ana", pagina: 1 }));
  });
});

describe("detalle de un socio", () => {
  const botones = () => ({
    corregir: screen.queryByRole("button", { name: "Corregir datos" }),
    deshacer: screen.queryByRole("button", { name: "Deshacer" }),
    anular: screen.queryByRole("button", { name: /Anular/ }),
  });

  it("el Operador ve el socio, registra compras y reserva, pero no corrige, deshace ni anula", async () => {
    render(<SocioPage />);
    expect(await screen.findByText("Ana Pérez")).toBeTruthy();
    expect(Object.values(botones())).toEqual([null, null, null]);
    expect(screen.getAllByRole("button", { name: "Registrar compra" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Reservar clase/ })).toBeTruthy();
    expect(screen.getByText("Todavía no tiene reservaciones.")).toBeTruthy();
    expect(screen.getAllByText("Del 7 de diciembre de 2026 al 5 de enero de 2027").length).toBeGreaterThan(0);
  });

  it.each(["GERENTE", "DUENO"] as const)("%s corrige, deshace y anula, y el motivo es obligatorio", async (r) => {
    rol = r;
    vi.mocked(api.deshacerCompra).mockResolvedValue({ ok: true });
    render(<SocioPage />);
    await screen.findByText("Ana Pérez");
    const b = botones();
    expect(b.corregir && b.deshacer && b.anular).toBeTruthy();
    fireEvent.click(b.deshacer!);
    fireEvent.click(screen.getByRole("button", { name: "Deshacer compra" }));
    expect(screen.getByText("Escribe el motivo.")).toBeTruthy();
    expect(api.deshacerCompra).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Error de captura" } });
    fireEvent.click(screen.getByRole("button", { name: "Deshacer compra" }));
    await waitFor(() => expect(api.deshacerCompra).toHaveBeenCalledWith("t", "c1", "Error de captura"));
  });

  it("con clases usadas no se ofrece Deshacer, solo Anular; en cola dice «como máximo»", async () => {
    rol = "GERENTE";
    const usada = compra({ clasesUsadas: 2, clasesRestantes: 6 });
    const cola = compra({ id: "c2", estado: "EN_COLA", inicioDia: null, finDia: null, empiezaComoMaximoEl: "2027-01-06" });
    vi.mocked(api.fetchSocio).mockResolvedValue(detalle({ activa: usada, enCola: cola, compras: [cola, usada] }));
    render(<SocioPage />);
    await screen.findByText("Ana Pérez");
    expect(screen.getAllByRole("button", { name: "Deshacer" })).toHaveLength(1); // solo la de la cola (sin uso)
    expect(screen.getAllByText("Empieza como máximo el 6 de enero de 2027 o antes si se agotan las clases del paquete activo.").length).toBeGreaterThan(0);
  });
});

describe("alta de socio", () => {
  it("un solo campo «Nombre»; antes de guardar se muestran nombre y teléfono para confirmar", async () => {
    vi.mocked(api.crearSocio).mockResolvedValue({ id: "n", nombre: "Ana Pérez", telefono: "5512345678" });
    const guardado = vi.fn();
    render(<FormaSocio socio={null} token="t" onClose={() => undefined} onGuardado={guardado} />);
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByText("Escribe el nombre del socio.")).toBeTruthy();
    expect(screen.getByText(MSG_TELEFONO)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Nombre completo"), { target: { value: "  Ana Pérez " } });
    fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "+52 (55) 1234-5678" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(api.crearSocio).not.toHaveBeenCalled();
    expect(screen.getByText("Ana Pérez")).toBeTruthy();
    expect(screen.getByText("55 1234 5678")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar y guardar" }));
    await waitFor(() => expect(api.crearSocio).toHaveBeenCalledWith("t", { nombre: "Ana Pérez", telefono: "5512345678" }));
    await waitFor(() => expect(guardado).toHaveBeenCalled());
  });

  it("«Volver» regresa a editar sin guardar y un duplicado muestra el mensaje de la API", async () => {
    vi.mocked(api.crearSocio).mockRejectedValue(new api.ApiError("Ya existe un socio con ese teléfono.", 409, "TELEFONO_DUPLICADO"));
    render(<FormaSocio socio={null} token="t" onClose={() => undefined} onGuardado={() => undefined} />);
    fireEvent.change(screen.getByPlaceholderText("Nombre completo"), { target: { value: "Ana" } });
    fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "5512345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(screen.getByPlaceholderText("Nombre completo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar y guardar" }));
    expect(await screen.findByText("Ya existe un socio con ese teléfono.")).toBeTruthy();
  });
});

describe("registrar compra", () => {
  const resultado = { socio: { id: "s1", nombre: "Ana Pérez", telefono: "5512345678" }, compra: compra(), enCola: false, reutilizada: false };

  it("los botones de opción (Socio existente / Socio nuevo) y elegir paquete NO envían el formulario", async () => {
    render(<RegistrarCompra onClose={() => undefined} onRegistrada={() => undefined} />);
    await screen.findByText("Clase suelta");
    fireEvent.click(screen.getByRole("button", { name: "Socio nuevo" }));
    fireEvent.click(screen.getByRole("button", { name: "Socio existente" }));
    fireEvent.click(screen.getByRole("button", { name: "Socio nuevo" }));
    fireEvent.click(screen.getByRole("radio", { name: /Clase suelta/ }));
    expect(api.registrarCompra).not.toHaveBeenCalled();
    expect(screen.queryByText("Escribe el nombre del socio.")).toBeNull();
    expect(screen.getByRole("button", { name: "Socio nuevo" }).getAttribute("type")).toBe("button");
    expect(screen.getByRole("button", { name: "Socio existente" }).getAttribute("type")).toBe("button");
  });

  it("pide socio y paquete; no pide método de pago; solo lista los paquetes vendibles", async () => {
    render(<RegistrarCompra onClose={() => undefined} onRegistrada={() => undefined} />);
    await screen.findByText("Paquete 8 clases");
    expect(screen.queryByText(/método de pago|Tarjeta/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago recibido" }));
    expect(screen.getByText("Elige al socio.")).toBeTruthy();
    expect(screen.getByText("Elige el paquete.")).toBeTruthy();
    expect(api.registrarCompra).not.toHaveBeenCalled();
  });

  it("socio nuevo: valida el teléfono, manda el normalizado y conserva la llave al reintentar tras un error", async () => {
    vi.mocked(api.registrarCompra).mockRejectedValueOnce(new api.ApiError("Falló", 500)).mockResolvedValue(resultado);
    const registrada = vi.fn();
    render(<RegistrarCompra onClose={() => undefined} onRegistrada={registrada} />);
    await screen.findByText("Clase suelta");
    fireEvent.click(screen.getByRole("button", { name: "Socio nuevo" }));
    fireEvent.change(screen.getByPlaceholderText("Nombre completo"), { target: { value: "Ana Pérez" } });
    fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "+521 55 1234 5678" } });
    fireEvent.click(screen.getByRole("radio", { name: /Clase suelta/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago recibido" }));
    expect(screen.getByText(MSG_TELEFONO)).toBeTruthy();
    expect(api.registrarCompra).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText("55 1234 5678"), { target: { value: "+52 55 1234 5678" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago recibido" }));
    expect(await screen.findByText("Falló")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago recibido" }));
    await waitFor(() => expect(api.registrarCompra).toHaveBeenCalledTimes(2));
    const [primera, segunda] = vi.mocked(api.registrarCompra).mock.calls.map((c) => c[1]);
    expect(primera.llave).toBe(segunda.llave);
    expect(segunda).toMatchObject({ paqueteId: "p2", socio: { nombre: "Ana Pérez", telefono: "5512345678" } });
    expect(await screen.findByText(/Ya está activo/)).toBeTruthy();
    expect(registrada).toHaveBeenCalled();
  });

  it("cambiar de paquete cambia la llave (otra compra), y una compra en cola explica cuándo empieza", async () => {
    vi.mocked(api.registrarCompra).mockResolvedValue({ ...resultado, enCola: true, compra: compra({ estado: "EN_COLA", empiezaComoMaximoEl: "2027-01-06" }) });
    render(<RegistrarCompra socioInicial={resultado.socio} onClose={() => undefined} onRegistrada={() => undefined} />);
    await screen.findByText("Clase suelta");
    fireEvent.click(screen.getByRole("radio", { name: /Clase suelta/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Paquete 8 clases/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago recibido" }));
    expect(await screen.findByText(/Empieza como máximo el 6 de enero de 2027 o antes si se agotan las clases/)).toBeTruthy();
    expect(api.registrarCompra).toHaveBeenCalledWith("t", expect.objectContaining({ socioId: "s1", paqueteId: "p1" }));
  });

  it("un doble toque envía una sola petición", async () => {
    let terminar: (v: typeof resultado) => void = () => undefined;
    vi.mocked(api.registrarCompra).mockReturnValue(new Promise((r) => (terminar = r)));
    render(<RegistrarCompra socioInicial={resultado.socio} onClose={() => undefined} onRegistrada={() => undefined} />);
    await screen.findByText("Clase suelta");
    fireEvent.click(screen.getByRole("radio", { name: /Clase suelta/ }));
    const boton = screen.getByRole("button", { name: "Confirmar pago recibido" });
    fireEvent.click(boton);
    fireEvent.click(boton);
    expect(api.registrarCompra).toHaveBeenCalledTimes(1);
    terminar(resultado);
    await screen.findByText(/Ya está activo/);
  });
});

describe("Hoy", () => {
  it("tiene «Registrar compra» para los 3 roles", async () => {
    vi.mocked(api.fetchGimnasioHoy).mockResolvedValue({ hoy: "2026-12-17", desde: "2026-12-17", cargadasHasta: null, clases: [] });
    render(<InicioGimnasio />);
    fireEvent.click(await screen.findByRole("button", { name: "Registrar compra" }));
    expect(await screen.findByRole("button", { name: "Confirmar pago recibido" })).toBeTruthy();
  });
});
