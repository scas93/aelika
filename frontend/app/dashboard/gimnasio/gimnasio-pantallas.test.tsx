import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import FormaPaquete, { erroresDePaquete } from "./ajustes/paquetes/forma-paquete";
import ClasesPage from "./clases/page";
import FormaClase from "./clases/forma-clase";
import { fechaLarga, listaDias } from "./modelo";
import * as api from "@/lib/api";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fetchClasesGimnasio: vi.fn(),
  fetchDisciplinas: vi.fn(async () => []),
  crearClaseGimnasio: vi.fn(async () => ({ creadas: 5 })),
}));
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ token: "t", rol: "DUENO", user: { rol: "DUENO" } }) }));

afterEach(cleanup);

const base = { nombre: "Paquete", clases: "10", ilimitadas: false, precio: "900", tarjeta: true, efectivo: true, limite: "" };

describe("validaciones del paquete", () => {
  it("precio mínimo y al menos un método de pago, con los mensajes de las pantallas", () => {
    expect(erroresDePaquete(base)).toEqual({});
    for (const precio of ["", "9.99", "0"]) {
      expect(erroresDePaquete({ ...base, precio }).precio).toBe("El precio mínimo es $10.00. Escribe un monto de $10.00 o más.");
    }
    expect(erroresDePaquete({ ...base, tarjeta: false, efectivo: false }).metodos).toBe("Elige al menos un método de pago.");
  });

  it("la clase de prueba fija 1 clase, solo tarjeta y una por persona, y exige precio", async () => {
    const guardar = vi.fn(async () => undefined);
    render(<FormaPaquete paquete={null} hayPrueba={false} onClose={() => undefined} onGuardar={guardar} />);
    fireEvent.click(screen.getByRole("switch", { name: /Clase de prueba/ }));
    expect((screen.getByRole("checkbox", { name: /Efectivo/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("checkbox", { name: /Efectivo/ }) as HTMLInputElement).checked).toBe(false);
    fireEvent.change(screen.getByPlaceholderText("Ej. Paquete 20 clases"), { target: { value: "Prueba" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar paquete" }));
    expect(screen.getByText(/El precio mínimo es \$10\.00/)).toBeTruthy();
    expect(guardar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText("0.00"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar paquete" }));
    expect(guardar).toHaveBeenCalledWith(
      expect.objectContaining({ esPrueba: true, clases: 1, aceptaTarjeta: true, aceptaEfectivo: false, limitePorPersona: 1, precio: 50 }),
    );
  });

  it("con una prueba ya creada no se ofrece otra", () => {
    render(<FormaPaquete paquete={null} hayPrueba onClose={() => undefined} onGuardar={async () => undefined} />);
    expect(screen.queryByRole("switch", { name: /Clase de prueba/ })).toBeNull();
  });
});

describe("fechas del gimnasio", () => {
  it("no se mueven de día con la zona del navegador", () => {
    expect(fechaLarga("2026-12-15")).toBe("Martes 15 de diciembre de 2026");
    expect(listaDias([4, 2])).toBe("martes y jueves");
  });
});

describe("clases repetidas por periodo", () => {
  const semana = (cargadasHasta: string | null) => ({ hoy: "2026-12-16", desde: "2026-12-16", cargadasHasta, clases: [] });

  it("dice hasta qué fecha hay clases cargadas, o avisa que no hay ninguna por venir", async () => {
    vi.mocked(api.fetchClasesGimnasio).mockResolvedValueOnce(semana("2027-01-05"));
    render(<ClasesPage />);
    expect(await screen.findByText("Clases cargadas hasta el 5 de enero")).toBeTruthy();
    cleanup();
    vi.mocked(api.fetchClasesGimnasio).mockResolvedValueOnce(semana(null));
    render(<ClasesPage />);
    expect(await screen.findByText("No hay clases por venir")).toBeTruthy();
  });

  it("la duración es 1 semana por defecto y se envía la elegida", () => {
    render(
      <FormaClase clase={null} fechaInicial="2026-12-21" disciplinas={[{ id: "d", nombre: "Funcional", clases: 0 }]} onClose={() => undefined} onListo={async () => undefined} />,
    );
    fireEvent.click(screen.getByRole("switch", { name: /Repetir clase/ }));
    const duracion = screen.getByRole("combobox", { name: /Repetir durante/ }) as HTMLSelectElement;
    expect(duracion.value).toBe("UNA_SEMANA");
    expect([...duracion.options].map((o) => o.text)).toEqual(["1 semana", "2 semanas", "1 mes", "2 meses"]);
    expect(screen.queryByText(/Repetir hasta/)).toBeNull();

    fireEvent.change(screen.getByRole("combobox", { name: /Disciplina/ }), { target: { value: "d" } });
    fireEvent.change(screen.getByPlaceholderText("Ej. Diego Ramírez"), { target: { value: "Ana" } });
    fireEvent.change(screen.getByPlaceholderText("14"), { target: { value: "14" } });
    fireEvent.change(screen.getByPlaceholderText("50"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText(/Hora de inicio/), { target: { value: "07:00" } });
    fireEvent.change(duracion, { target: { value: "DOS_MESES" } });
    fireEvent.submit(duracion.closest("form")!);
    expect(api.crearClaseGimnasio).toHaveBeenCalledWith("t", expect.objectContaining({ fecha: "2026-12-21", dias: [1], periodo: "DOS_MESES" }));
  });
});
