import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

let vista = "";
vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "somara" }),
  usePathname: () => "/somara",
  useSearchParams: () => new URLSearchParams(vista ? `v=${vista}` : ""),
}));
const { default: TiendaGimnasio } = await import("./page");

const info = { nombre: "Gym Uno", logoUrl: null, colorMarca: null, ubicacion: null, horasCancelacion: 6, accesoDisponible: true };
const clase = {
  id: "c1", disciplina: "TRX", instructor: "Diego", fecha: "2026-09-30", hora: "18:00", horaFin: "18:50",
  duracionMinutos: 50, disponibles: 3, estado: "PROXIMA",
};
const horario = { hoy: "2026-09-30", hasta: "2026-10-07", clases: [clase] };
const socio = {
  nombre: "Mariana López", hoy: "2026-09-30", horasCancelacion: 6, paquete: null, enCola: null,
  tuvoPaquete: false, puedeReservar: false,
  reservaciones: [
    { id: "r1", claseId: "x", disciplina: "Yoga", instructor: "Ana", fecha: "2026-10-01", hora: "09:00",
      estado: "CLASE_CANCELADA", cambioDeHorario: false, canceladaPorElGimnasio: false, puedeCancelar: false,
      marcada: false, devolveria: false, porVenir: false },
    { id: "r2", claseId: "y", disciplina: "Box", instructor: "Luis", fecha: "2026-10-02", hora: "20:00",
      estado: "ACTIVA", cambioDeHorario: true, canceladaPorElGimnasio: false, puedeCancelar: true,
      marcada: false, devolveria: false, porVenir: true },
  ],
};

function api(opciones: { conSesion?: boolean; info?: object } = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
    const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
    const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status });
    if (ruta === "") return json({ ...info, ...opciones.info });
    if (ruta === "/yo") return opciones.conSesion ? json(socio) : json({ message: "Tu sesión terminó." }, 401);
    if (ruta === "/horario" || ruta === "/yo/horario") return json(horario);
    if (ruta === "/paquetes") return json([{ id: "p1", nombre: "8 clases", clases: 8, precio: "890.00", vigenciaDias: 30 }]);
    return json({}, 404);
  });
}

describe("tienda del gimnasio", () => {
  beforeEach(() => {
    vista = "";
    window.scrollTo = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("el visitante ve el menú y «Entrar», sin «Cerrar sesión»", async () => {
    api();
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Entrena con nosotros")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cerrar sesión" })).toBeNull();
  });

  it("sin forma de mandar el código no se ofrece entrar", async () => {
    api({ info: { accesoDisponible: false } });
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Para reservar, pregunta en recepción.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Entrar" })).toBeNull();
  });

  it("el horario cubre 8 días y los paquetes no tienen botón de pedir", async () => {
    vista = "horario";
    api();
    render(<TiendaGimnasio />);
    const dias = within(await screen.findByRole("group", { name: "Día" })).getAllByRole("button");
    expect(dias).toHaveLength(8);
    cleanup();
    vista = "paquetes";
    render(<TiendaGimnasio />);
    expect(await screen.findByText("$890.00")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /comprar|pedir/i })).toBeNull();
  });

  it("el socio ve lo que el gimnasio canceló o movió, que no tiene paquete y «Cerrar sesión»", async () => {
    api({ conSesion: true });
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Hola, Mariana")).toBeTruthy();
    const avisos = screen.getAllByRole("status").map((n) => n.textContent);
    expect(avisos.join(" ")).toContain("canceló la clase de Yoga");
    expect(avisos.join(" ")).toContain("Se te devolvió la clase");
    expect(avisos.join(" ")).toContain("cambió el horario de Box");
    expect(screen.getByText(/Cómpralo en recepción/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeTruthy();
  });

  it("las horas de cancelación salen de Ajustes y al cancelar se pide confirmar", async () => {
    vista = "reservaciones";
    api({ conSesion: true });
    render(<TiendaGimnasio />);
    expect(await screen.findByText(/con 6 horas o más/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar clase" }));
    expect(screen.getByRole("dialog").textContent).toContain("no se te devuelve la clase");
  });
});
