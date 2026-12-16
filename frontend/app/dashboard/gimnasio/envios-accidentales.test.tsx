import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import FormaClase from "./clases/forma-clase";
import FormaPaquete from "./ajustes/paquetes/forma-paquete";
import NegocioPage from "./ajustes/negocio/page";
import UsuariosPage from "./ajustes/usuarios/page";
import DisciplinasPage from "./disciplinas/page";
import * as api from "@/lib/api";

// Tocar una opción dentro de un formulario no lo envía: un `<button>` sin `type` es de envío, y el componente compartido no lo pone.
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  crearClaseGimnasio: vi.fn(async () => ({ creadas: 1 })),
  fetchAjustesGimnasio: vi.fn(async () => ({ nombre: "Gimnasio", colorMarca: null, horasCancelacion: 12 })),
  guardarAjustesGimnasio: vi.fn(async (_t: string, datos: object) => datos),
  fetchDisciplinas: vi.fn(async () => []),
  fetchUsers: vi.fn(async () => []),
}));
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", user: { id: "u", rol: "DUENO" } }) }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

/** Dentro de un formulario, ningún botón queda sin decir qué es. */
const sinTipo = () => [...document.querySelectorAll("form button:not([type])")].map((b) => b.textContent);

const disciplinas = [{ id: "d", nombre: "Funcional", clases: 0 }];
const nuevaClase = (fechaInicial = "2026-12-21") =>
  render(<FormaClase clase={null} fechaInicial={fechaInicial} disciplinas={disciplinas} onClose={() => undefined} onListo={async () => undefined} />);
const dia = (nombre: string) => screen.getByRole("button", { name: nombre });
const marcados = () => ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].filter((d) => dia(d).getAttribute("aria-pressed") === "true");
const cambiarFecha = (valor: string) => fireEvent.change(screen.getByLabelText(/Fecha de inicio/), { target: { value: valor } });
const repetir = () => fireEvent.click(screen.getByRole("switch", { name: /Repetir clase/ }));
function llenar() {
  fireEvent.change(screen.getByRole("combobox", { name: /Disciplina/ }), { target: { value: "d" } });
  fireEvent.change(screen.getByPlaceholderText("Ej. Diego Ramírez"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByPlaceholderText("14"), { target: { value: "14" } });
  fireEvent.change(screen.getByPlaceholderText("50"), { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText(/Hora de inicio/), { target: { value: "07:00" } });
}

describe("Nueva clase", () => {
  it("tocar un día solo lo marca o desmarca; se crea con «Guardar clase»", () => {
    nuevaClase();
    llenar();
    repetir();
    for (const d of ["Mar", "Jue", "Jue", "Lun"]) fireEvent.click(dia(d));
    expect(marcados()).toEqual(["Mar"]);
    expect(api.crearClaseGimnasio).not.toHaveBeenCalled();
    expect(sinTipo()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Guardar clase" }));
    expect(api.crearClaseGimnasio).toHaveBeenCalledTimes(1);
    expect(api.crearClaseGimnasio).toHaveBeenCalledWith("t", expect.objectContaining({ dias: [2] }));
  });

  it("con campos sin llenar, tocar un día no dispara las validaciones", () => {
    nuevaClase();
    repetir();
    fireEvent.click(dia("Vie"));
    expect(screen.queryByText("Elige una disciplina.", { selector: "span" })).toBeNull();
  });

  it("el día por omisión sigue a la fecha de inicio", () => {
    nuevaClase(); // lunes
    repetir();
    expect(marcados()).toEqual(["Lun"]);
    cambiarFecha("2026-12-18");
    expect(marcados()).toEqual(["Vie"]);
    repetir();
    cambiarFecha("2026-12-19");
    repetir();
    expect(marcados()).toEqual(["Sáb"]);
  });

  it("una vez elegidos a mano, cambiar la fecha no los toca", () => {
    nuevaClase();
    repetir();
    fireEvent.click(dia("Mié"));
    cambiarFecha("2026-12-18");
    expect(marcados()).toEqual(["Lun", "Mié"]);
    fireEvent.click(dia("Lun"));
    fireEvent.click(dia("Mié"));
    cambiarFecha("2026-12-19");
    expect(marcados()).toEqual([]);
  });
});

describe("Ajustes › Negocio", () => {
  it("elegir horas o color solo cambia la selección; se guarda con el botón", async () => {
    render(<NegocioPage />);
    const horas = await screen.findByRole("button", { name: "24" });
    fireEvent.click(horas);
    fireEvent.click(screen.getByRole("radio", { name: "Violeta" }));
    expect(horas.getAttribute("aria-pressed")).toBe("true");
    expect(api.guardarAjustesGimnasio).not.toHaveBeenCalled();
    expect(sinTipo()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(api.guardarAjustesGimnasio).toHaveBeenCalledTimes(1);
    expect(api.guardarAjustesGimnasio).toHaveBeenCalledWith("t", expect.objectContaining({ horasCancelacion: 24, colorMarca: "VIOLETA" }));
  });
});

describe("los demás formularios del gimnasio", () => {
  it("Paquete: sus interruptores y casillas no lo envían", () => {
    const guardar = vi.fn(async () => undefined);
    render(<FormaPaquete paquete={null} hayPrueba={false} onClose={() => undefined} onGuardar={guardar} />);
    const forma = document.querySelector("form")!;
    const enviar = vi.fn();
    forma.addEventListener("submit", enviar);
    for (const control of [...within(forma).getAllByRole("switch"), ...within(forma).getAllByRole("checkbox")]) fireEvent.click(control);
    expect(enviar).not.toHaveBeenCalled();
    expect(sinTipo()).toEqual([]);
  });

  it("Usuarios y Disciplinas", async () => {
    render(<UsuariosPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Agregar|Nuevo/ }));
    expect(document.querySelector("form")).toBeTruthy();
    expect(sinTipo()).toEqual([]);
    cleanup();
    render(<DisciplinasPage />);
    await screen.findByRole("button", { name: "Agregar disciplina" });
    expect(sinTipo()).toEqual([]);
  });
});
