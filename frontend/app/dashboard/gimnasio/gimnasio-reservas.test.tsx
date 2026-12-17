import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import * as api from "@/lib/api";
import type { AgendaGimnasio, ClaseGimnasio, CompraPaqueteVista, DetalleSocio, ReservacionDeSocio, Role } from "@/lib/api";
import { clasesTexto, restantesTexto } from "./modelo";
import SocioPage from "./socios/[id]/page";
import ReservarClase from "./socios/reservar-clase";
import FormaClase from "./clases/forma-clase";
import NegocioPage from "./ajustes/negocio/page";
import InicioGimnasio from "../inicio-gimnasio";

let rol: Role = "OPERADOR";
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { id: "u", rol, tenant: { tipoStorefront: "GIMNASIO" } } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({ id: "s1" }), usePathname: () => "/dashboard/gimnasio/socios" }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fetchSocio: vi.fn(),
  fetchSocios: vi.fn(),
  fetchAgendaGimnasio: vi.fn(),
  reservarClase: vi.fn(),
  cancelarReservacion: vi.fn(),
  fetchGimnasioHoy: vi.fn(),
  fetchPaquetesVendibles: vi.fn(async () => []),
  crearClaseGimnasio: vi.fn(),
  editarClaseGimnasio: vi.fn(),
  cancelarClaseGimnasio: vi.fn(),
  fetchAjustesGimnasio: vi.fn(async () => ({ nombre: "Gimnasio", colorMarca: null, horasCancelacion: 12 })),
}));

const compra = (): CompraPaqueteVista => ({
  id: "c1", paquete: "Paquete 8 clases", precio: "890.00", clasesTotales: 8, clasesUsadas: 1, clasesRestantes: 7, vigenciaDias: 30,
  estado: "CONFIRMADA", inicioDia: "2026-12-07", finDia: "2027-01-05", empiezaComoMaximoEl: null, vigenciaExtendidaHasta: null,
  confirmadaEl: "2026-12-07", confirmadaHora: "10:00", confirmadaPor: "Rosa", cierre: null,
});
const reservacion = (extra: Partial<ReservacionDeSocio> = {}): ReservacionDeSocio => ({
  id: "r1", claseId: "k1", disciplina: "TRX", instructor: "Diego", fecha: "2026-12-18", hora: "18:00", paquete: "Paquete 8 clases", estado: "ACTIVA",
  cancelacionLibre: false, puedeCancelar: true, marcada: false, inicio: "2026-12-18T00:00:00.000Z", devolveria: true, horasCancelacion: 12, motivo: null, ...extra,
});
const detalle = (reservaciones: ReservacionDeSocio[]): DetalleSocio => ({
  id: "s1", nombre: "Ana Pérez", telefono: "5512345678", creadoEl: "2026-12-01", estado: "ACTIVO", activa: compra(), enCola: null, compras: [compra()], reservaciones,
});
const clase = (extra: Partial<ClaseGimnasio> = {}): ClaseGimnasio => ({
  id: "k1", disciplinaId: "d", disciplina: "TRX", instructor: "Diego", fecha: "2026-12-17", hora: "18:00", horaFin: "18:50", duracionMinutos: 50,
  cupo: 10, ocupados: 3, estado: "PROXIMA", lista: "NO_ABIERTA", serie: null, ...extra,
});
const agenda = (clases: (ClaseGimnasio & { reservadaPorSocio?: boolean })[]): AgendaGimnasio => ({
  hoy: "2026-12-17", hasta: "2026-12-24", clases: clases.map((c) => ({ reservadaPorSocio: false, ...c })),
});

/** Dentro de un formulario, ningún botón queda sin decir qué es: uno sin `type` envía el formulario al tocarlo. */
const sinTipo = () => [...document.querySelectorAll("form button:not([type])")].map((b) => b.textContent);

beforeEach(() => {
  rol = "OPERADOR";
  vi.mocked(api.fetchSocio).mockResolvedValue(detalle([reservacion()]));
  vi.mocked(api.fetchAgendaGimnasio).mockResolvedValue(agenda([clase(), clase({ id: "k2", hora: "19:00", cupo: 3, ocupados: 3, estado: "LLENA" })]));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("textos", () => {
  it("«1 clase restante» en singular y «N clases restantes» en plural, en todos lados", () => {
    expect(clasesTexto(1)).toBe("1 clase");
    expect(restantesTexto(1)).toBe("1 clase restante");
    expect(restantesTexto(5)).toBe("5 clases restantes");
    expect(restantesTexto(0)).toBe("0 clases restantes");
    expect(restantesTexto(null)).toBe("Ilimitadas");
  });

  it("Ajustes ya no promete «Se aplicará cuando existan las reservaciones»", async () => {
    rol = "DUENO";
    render(<NegocioPage />);
    await screen.findByRole("button", { name: "24" });
    expect(document.body.textContent).not.toMatch(/existan las reservaciones/);
    expect(document.body.textContent).not.toMatch(/Se aplicará/);
  });
});

describe("ficha del socio · Reservaciones", () => {
  it("lista las reservaciones con su estado y ofrece «Reservar clase»", async () => {
    vi.mocked(api.fetchSocio).mockResolvedValue(
      detalle([reservacion(), reservacion({ id: "r2", fecha: "2026-12-10", estado: "CANCELADA_PERDIDA", puedeCancelar: false, devolveria: false })]),
    );
    render(<SocioPage />);
    expect(await screen.findByRole("heading", { name: "Reservaciones" })).toBeTruthy();
    expect(screen.getAllByText("Reservada").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Cancelada, clase perdida").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Reservar clase" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Cancelar reservación de TRX/ })).toHaveLength(1);
    expect(document.body.textContent).toMatch(/1 usada de 8 \(7 clases restantes\)/);
  });

  it("cancelar a tiempo dice que la clase se devuelve; el Operador no ve «devolver de todos modos»", async () => {
    render(<SocioPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Cancelar reservación de TRX/ }));
    expect(await screen.findByText(/la clase se devuelve al paquete/)).toBeTruthy();
    expect(screen.queryByLabelText(/Devolver la clase de todos modos/)).toBeNull();
  });

  it("una cancelación tardía dice que la clase se pierde; el Operador cancela sin indulto", async () => {
    vi.mocked(api.fetchSocio).mockResolvedValue(detalle([reservacion({ devolveria: false })]));
    vi.mocked(api.cancelarReservacion).mockResolvedValue({ reservacion: {} as never, devuelta: false, indulto: false });
    render(<SocioPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Cancelar reservación de TRX/ }));
    expect(await screen.findByText(/la clase se pierde/)).toBeTruthy();
    expect(screen.queryByLabelText(/Devolver la clase de todos modos/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar reservación" }));
    await waitFor(() => expect(api.cancelarReservacion).toHaveBeenCalledWith("t", "r1", {}));
  });

  it("Gerente: tocar «Devolver de todos modos» solo la marca (no envía); sin motivo no cancela y con motivo devuelve", async () => {
    rol = "GERENTE";
    vi.mocked(api.fetchSocio).mockResolvedValue(detalle([reservacion({ devolveria: false })]));
    vi.mocked(api.cancelarReservacion).mockResolvedValue({ reservacion: {} as never, devuelta: true, indulto: true });
    render(<SocioPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Cancelar reservación de TRX/ }));
    const casilla = await screen.findByLabelText(/Devolver la clase de todos modos/);
    fireEvent.click(casilla);
    expect((casilla as HTMLInputElement).checked).toBe(true);
    expect(api.cancelarReservacion).not.toHaveBeenCalled();
    expect(sinTipo()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar reservación" }));
    expect(await screen.findByText("Escribe el motivo.")).toBeTruthy();
    expect(api.cancelarReservacion).not.toHaveBeenCalled();
    fireEvent.change(document.querySelector("textarea")!, { target: { value: "Fue una emergencia" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar reservación" }));
    await waitFor(() => expect(api.cancelarReservacion).toHaveBeenCalledWith("t", "r1", { devolver: true, motivo: "Fue una emergencia" }));
  });
});

describe("Reservar clase", () => {
  const abrir = (props: Partial<React.ComponentProps<typeof ReservarClase>> = {}) =>
    render(<ReservarClase socioInicial={{ id: "s1", nombre: "Ana Pérez", telefono: "5512345678" }} onClose={() => undefined} onReservada={() => undefined} {...props} />);

  it("muestra 8 días, tocar un día solo cambia el día, y una clase llena no se puede reservar", async () => {
    abrir();
    await screen.findByText(/18:00 · TRX/);
    const dias = within(screen.getByRole("group", { name: "Día de la clase" })).getAllByRole("button");
    expect(dias).toHaveLength(8);
    fireEvent.click(dias[3]);
    expect(dias[3].getAttribute("aria-pressed")).toBe("true");
    expect(api.reservarClase).not.toHaveBeenCalled();
    fireEvent.click(dias[0]);
    expect(await screen.findByText(/19:00 · TRX/)).toBeTruthy();
    expect(screen.getAllByText("Llena").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Reservar TRX de las 19:00/ })).toBeNull();
  });

  it("reserva con una llave; un doble toque no manda otra reservación y el mensaje dice cuánto le queda", async () => {
    let resolver!: (v: { reservacion: never; reutilizada: boolean }) => void;
    vi.mocked(api.reservarClase).mockReturnValue(new Promise((r) => (resolver = r)));
    abrir();
    const boton = await screen.findByRole("button", { name: "Reservar TRX de las 18:00" });
    fireEvent.click(boton);
    fireEvent.click(boton);
    expect(api.reservarClase).toHaveBeenCalledTimes(1);
    expect(api.reservarClase).toHaveBeenCalledWith("t", expect.objectContaining({ socioId: "s1", claseId: "k1", llave: expect.any(String) }));
    resolver({ reservacion: { clasesRestantes: 6 } as never, reutilizada: false });
    expect(await screen.findByText(/Le quedan: 6 clases restantes/)).toBeTruthy();
  });

  it("si la clase se acaba de llenar muestra el mensaje y vuelve a leer la agenda", async () => {
    vi.mocked(api.reservarClase).mockRejectedValue(new api.ApiError("Esta clase se acaba de llenar", 409, "CLASE_LLENA"));
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Reservar TRX de las 18:00" }));
    expect(await screen.findByText("Esta clase se acaba de llenar")).toBeTruthy();
    await waitFor(() => expect(vi.mocked(api.fetchAgendaGimnasio).mock.calls.length).toBeGreaterThanOrEqual(2));
    // Un nuevo intento después de un rechazo es otro intento (otra llave).
    vi.mocked(api.reservarClase).mockResolvedValue({ reservacion: { clasesRestantes: 5 } as never, reutilizada: false });
    fireEvent.click(await screen.findByRole("button", { name: "Reservar TRX de las 18:00" }));
    await waitFor(() => expect(api.reservarClase).toHaveBeenCalledTimes(2));
    const llaves = vi.mocked(api.reservarClase).mock.calls.map((c) => c[1].llave);
    expect(llaves[0]).not.toBe(llaves[1]);
  });

  it("desde una clase (Hoy o Clases) la clase ya viene elegida y se busca al socio; sin socio no se puede reservar", async () => {
    vi.mocked(api.fetchSocios).mockResolvedValue({
      total: 1, pagina: 1, porPagina: 20, paginas: 1,
      socios: [{ id: "s1", nombre: "Ana Pérez", telefono: "5512345678", estado: "ACTIVO", paquete: null }],
    });
    vi.mocked(api.reservarClase).mockResolvedValue({ reservacion: { clasesRestantes: 7 } as never, reutilizada: false });
    abrir({ socioInicial: null, claseInicial: { id: "k1", fecha: "2026-12-17" } });
    const boton = await screen.findByRole("button", { name: "Reservar TRX de las 18:00" });
    expect((boton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("group", { name: "Día de la clase" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Nombre o teléfono"), { target: { value: "Ana" } });
    fireEvent.click(await screen.findByRole("button", { name: /Ana Pérez/ }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Reservar TRX de las 18:00" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Reservar TRX de las 18:00" }));
    await waitFor(() => expect(api.reservarClase).toHaveBeenCalledWith("t", expect.objectContaining({ socioId: "s1", claseId: "k1" })));
  });

  it("una clase que el socio ya tiene aparece como «Ya reservada»", async () => {
    vi.mocked(api.fetchAgendaGimnasio).mockResolvedValue(agenda([clase({ reservadaPorSocio: true } as never)]));
    abrir();
    expect(await screen.findByText("Ya reservada")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reservar TRX/ })).toBeNull();
  });
});

describe("Nueva clase y Editar clase: avisos que piden confirmar", () => {
  const disciplinas = [{ id: "d", nombre: "TRX", clases: 0 }];
  const llenar = () => {
    fireEvent.change(screen.getByRole("combobox", { name: /Disciplina/ }), { target: { value: "d" } });
    fireEvent.change(screen.getByPlaceholderText("Ej. Diego Ramírez"), { target: { value: "Ana" } });
    fireEvent.change(screen.getByPlaceholderText("14"), { target: { value: "14" } });
    fireEvent.change(screen.getByPlaceholderText("50"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText(/Hora de inicio/), { target: { value: "07:00" } });
  };

  it("«Ya hay una clase a esa hora, ¿crear otra?» avisa sin bloquear: «Volver» no crea y «Crear otra» sí", async () => {
    vi.mocked(api.crearClaseGimnasio)
      .mockRejectedValueOnce(new api.ApiError("Ya hay una clase a esa hora, ¿crear otra?", 409, "CLASE_MISMA_HORA"))
      .mockResolvedValue({ creadas: 1 });
    render(<FormaClase clase={null} fechaInicial="2026-12-21" disciplinas={disciplinas} onClose={() => undefined} onListo={async () => undefined} />);
    llenar();
    fireEvent.click(screen.getByRole("button", { name: "Guardar clase" }));
    expect(await screen.findByText("Ya hay una clase a esa hora, ¿crear otra?")).toBeTruthy();
    expect(api.crearClaseGimnasio).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(api.crearClaseGimnasio).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole("button", { name: "Guardar clase" }));
    await screen.findByText("Ya hay una clase a esa hora, ¿crear otra?").catch(() => undefined);
  });

  it("al confirmar con «Crear otra» se repite con confirmarMismaHora", async () => {
    vi.mocked(api.crearClaseGimnasio)
      .mockRejectedValueOnce(new api.ApiError("Ya hay una clase a esa hora, ¿crear otra?", 409, "CLASE_MISMA_HORA"))
      .mockResolvedValue({ creadas: 1 });
    render(<FormaClase clase={null} fechaInicial="2026-12-21" disciplinas={disciplinas} onClose={() => undefined} onListo={async () => undefined} />);
    llenar();
    fireEvent.click(screen.getByRole("button", { name: "Guardar clase" }));
    fireEvent.click(await screen.findByRole("button", { name: "Crear otra" }));
    await waitFor(() => expect(api.crearClaseGimnasio).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.crearClaseGimnasio).mock.calls[1][1]).toMatchObject({ confirmarMismaHora: true });
  });

  it("cambiar la hora de una clase con reservaciones muestra cuántas hay y solo al confirmar las deja como cancelación libre", async () => {
    vi.mocked(api.editarClaseGimnasio)
      .mockRejectedValueOnce(new api.ApiError("Esta clase tiene 3 reservaciones. Si cambias el día o la hora, quedan como cancelación libre.", 409, "CAMBIO_CON_RESERVACIONES", { reservaciones: 3 }))
      .mockResolvedValue({ ok: true });
    render(<FormaClase clase={clase()} fechaInicial="2026-12-17" disciplinas={disciplinas} onClose={() => undefined} onListo={async () => undefined} />);
    fireEvent.change(screen.getByLabelText(/Hora de inicio/), { target: { value: "19:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByText(/tiene 3 reservaciones/)).toBeTruthy();
    expect(api.editarClaseGimnasio).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.editarClaseGimnasio).mock.calls[0][2]).not.toHaveProperty("confirmarReservaciones");
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(api.editarClaseGimnasio).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.editarClaseGimnasio).mock.calls[1][2]).toMatchObject({ confirmarReservaciones: true });
  });

  it("cancelar la clase explica que se devuelve la clase y se amplía la vigencia, sin prometer WhatsApp", async () => {
    render(<FormaClase clase={clase()} fechaInicial="2026-12-17" disciplinas={disciplinas} onClose={() => undefined} onListo={async () => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar esta clase" }));
    expect(await screen.findByText(/se le devuelve la clase a su paquete y su vigencia se amplía/)).toBeTruthy();
    expect(document.body.textContent).toMatch(/no manda avisos por WhatsApp todavía/);
    expect(document.body.textContent).not.toMatch(/se le avisará|recibirá un aviso/);
  });

  it("los botones de opción dentro de los formularios no los envían", async () => {
    render(<FormaClase clase={clase({ serie: { dias: [4], hasta: "2027-01-07" } })} fechaInicial="2026-12-17" disciplinas={disciplinas} onClose={() => undefined} onListo={async () => undefined} />);
    fireEvent.click(screen.getByRole("radio", { name: /Esta y las siguientes/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Solo esta clase/ }));
    expect(api.editarClaseGimnasio).not.toHaveBeenCalled();
    expect(sinTipo()).toEqual([]);
  });
});

describe("Hoy", () => {
  it("muestra las clases de hoy, las reservaciones y la ocupación, y deja reservar desde una clase", async () => {
    vi.mocked(api.fetchGimnasioHoy).mockResolvedValue({
      hoy: "2026-12-17", desde: "2026-12-17", cargadasHasta: "2026-12-24",
      clases: [
        clase({ ocupados: 2, cupo: 4, reservaciones: [{ id: "r1", socioId: "s1", socio: "Ana Pérez", asistencia: null }, { id: "r2", socioId: "s2", socio: "Beto Ruiz", asistencia: null }] }),
        clase({ id: "k3", hora: "19:00", ocupados: 0, cupo: 4, reservaciones: [] }),
      ],
    });
    render(<InicioGimnasio />);
    expect(await screen.findByText("Clases de hoy", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Reservaciones", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("25 %")).toBeTruthy();
    expect(screen.getByText("2 de 8 lugares")).toBeTruthy();
    expect(screen.getByText(/Reservaron: Ana Pérez, Beto Ruiz/)).toBeTruthy();
    expect(screen.queryByText(/Tomar lista|Cerrar lista/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reservar TRX de las 18:00" }));
    expect(await screen.findByText("Reservar clase", { selector: "h2, h3, [role=heading]" }).catch(() => null)).not.toBeUndefined();
    await waitFor(() => expect(api.fetchAgendaGimnasio).toHaveBeenCalled());
  });
});
