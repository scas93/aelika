import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { ClaseReservada, DetalleClase, DetalleClaseVisitante, Reservaciones } from "./socio";
import type { ClaseTienda, ReservacionSocio, Socio } from "@/lib/gimnasio-tienda-api";

const clase: ClaseTienda = {
  id: "c1", disciplina: "Cross Training", instructor: "Diego", fecha: "2026-12-16", hora: "18:00", horaFin: "18:50",
  duracionMinutos: 50, disponibles: 2, estado: "PROXIMA", reservacionId: null,
};
const socio: Socio = {
  nombre: "Mariana López", hoy: "2026-12-15", horasCancelacion: 6, estadoPaquete: "ACTIVO", tuvoPaquete: true, puedeReservar: true,
  reservaHasta: "2026-12-22", enCola: null, reservaciones: [],
  paquete: { nombre: "Paquete 12 clases", ilimitado: false, clasesRestantes: 7, clasesTotales: 12, venceEl: "2027-01-06", vigenciaExtendida: false },
};
const reserva: ReservacionSocio = {
  id: "r1", claseId: "x", disciplina: "Yoga", instructor: "Sofía", fecha: "2026-12-16", hora: "18:00", estado: "ACTIVA",
  cambioDeHorario: false, canceladaPorElGimnasio: false, puedeCancelar: true, marcada: false, devolveria: true,
  inicio: "2026-12-17T00:00:00Z", porVenir: true,
};
const textos = { sinPaquete: "Para reservar necesitas un paquete vigente.", menu: "", otro: "" };

function responde(status: number, cuerpo: object) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(cuerpo), { status }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("detalle y confirmación de una clase", () => {
  const ir = vi.fn();
  const pantalla = (s: Partial<Socio> = {}, c: Partial<ClaseTienda> = {}, onReservada = vi.fn(async () => {})) => {
    render(
      <DetalleClase slug="somara" clase={{ ...clase, ...c }} socio={{ ...socio, ...s }} textos={textos}
        onAtras={vi.fn()} onReservada={onReservada} onError={vi.fn()} ir={ir} />,
    );
    return onReservada;
  };
  const confirmar = () => screen.queryByRole("button", { name: "Confirmar reserva" }) as HTMLButtonElement | null;

  it("avisa el saldo y un doble clic reserva una sola vez", async () => {
    const espia = responde(200, { id: "r9" });
    const reservada = pantalla();
    expect(screen.getByText("Se usará 1 clase")).toBeTruthy();
    expect(screen.getByText("De tu Paquete 12 clases. Te quedarán 6.")).toBeTruthy();
    fireEvent.click(confirmar()!);
    fireEvent.click(confirmar()!);
    await vi.waitFor(() => expect(reservada).toHaveBeenCalledTimes(1));
    expect(espia).toHaveBeenCalledTimes(1);
  });

  it("llena: sin botón apagado, con «Ver otras clases»", () => {
    pantalla({}, { estado: "LLENA", disponibles: 0 });
    expect(screen.getByText("Esta clase está llena")).toBeTruthy();
    expect(confirmar()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver otras clases" }));
    expect(ir).toHaveBeenLastCalledWith("reservar");
  });

  it("si se llena al confirmar, lo dice y quita el botón", async () => {
    responde(409, { code: "CLASE_LLENA", message: "Esta clase se acaba de llenar." });
    pantalla();
    fireEvent.click(confirmar()!);
    expect(await screen.findByText("Esta clase se acaba de llenar")).toBeTruthy();
    expect(screen.getByText(/No se descontó ninguna clase/)).toBeTruthy();
    expect(confirmar()).toBeNull();
  });

  it.each([
    ["MISMA_HORA", "Ya tienes una clase a esa hora", "Ver otros horarios", "Ver mis reservaciones"],
    ["CLASE_FUERA_DE_VIGENCIA", "Esta clase queda fuera de tu paquete", "Comprar paquete", "Ver otros horarios"],
    ["SIN_SALDO", "No tienes clases disponibles", "Comprar paquete", "Ver mis reservaciones"],
    ["SIN_PAQUETE", "Necesitas un paquete para reservar", "Comprar paquete", "Ver otros horarios"],
  ])("rechazo %s: título, dos salidas y «Confirmar reserva» apagado", async (code, titulo, una, otra) => {
    responde(409, { code, message: "Lo que dijo el servidor." });
    pantalla({ reservaciones: [reserva] });
    fireEvent.click(confirmar()!);
    expect((await screen.findByRole("alert")).textContent).toContain(titulo);
    expect(screen.getByRole("button", { name: una })).toBeTruthy();
    expect(screen.getByRole("button", { name: otra })).toBeTruthy();
    expect(confirmar()!.disabled).toBe(true);
    if (code === "MISMA_HORA") expect(screen.getByText(/Tienes Yoga el .* a las 18:00/)).toBeTruthy();
  });

  it("con un paquete en cola no se ofrece comprar otro", async () => {
    responde(409, { code: "CLASE_FUERA_DE_VIGENCIA", message: "Es después de que vence." });
    pantalla({ enCola: { nombre: "8 clases", clases: 8, vigenciaDias: 30, empiezaComoMaximoEl: "2027-01-07" } });
    fireEvent.click(confirmar()!);
    expect(await screen.findByText("Tu paquete vence")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Comprar paquete" })).toBeNull();
  });

  it("un error que no es un rechazo deja reintentar", async () => {
    responde(500, { message: "Algo falló." });
    pantalla();
    fireEvent.click(confirmar()!);
    expect(await screen.findByText("Algo falló.")).toBeTruthy();
    expect(confirmar()!.disabled).toBe(false);
  });

  it("sin clases se sabe antes de intentar", () => {
    pantalla({ puedeReservar: false, paquete: { ...socio.paquete!, clasesRestantes: 0 } });
    expect(screen.getByText("No tienes clases disponibles")).toBeTruthy();
    expect(screen.getByText("0 clases")).toBeTruthy();
    expect(confirmar()!.disabled).toBe(true);
  });

  it("«Clase reservada» muestra la clase y lo que queda", () => {
    const onInicio = vi.fn();
    render(<ClaseReservada clase={clase} socio={socio} onInicio={onInicio} />);
    expect(screen.getByRole("heading", { name: "Clase reservada" })).toBeTruthy();
    expect(screen.getByText("Te esperamos, Mariana.")).toBeTruthy();
    expect(screen.getByText("7 clases")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ir al inicio" }));
    expect(onInicio).toHaveBeenCalled();
  });

  it("el visitante sin forma de entrar solo consulta", () => {
    render(<DetalleClaseVisitante clase={clase} horasCancelacion={6} hayPrueba={false} onAtras={vi.fn()} onPaquetes={vi.fn()} />);
    expect(screen.getByText("Para reservar, pregunta en recepción.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Elegir paquete" })).toBeNull();
  });
});

describe("mis reservaciones", () => {
  const pantalla = (reservaciones: ReservacionSocio[]) =>
    render(<Reservaciones slug="somara" socio={{ ...socio, reservaciones }} onAtras={vi.fn()} onCambio={vi.fn(async () => {})} onError={vi.fn()} ir={vi.fn()} />);

  it.each([
    [true, "Se te devuelve la clase."],
    [false, "así que no se te devuelve la clase. Quedan 7 clases en tu paquete."],
  ])("cancelar (devuelve: %s): el diálogo lo dice y se cierra con la X sin cancelar", (devolveria, texto) => {
    const espia = responde(200, { devuelta: devolveria });
    pantalla([{ ...reserva, devolveria }]);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar clase" }));
    const dialogo = screen.getByRole("dialog");
    expect(dialogo.textContent).toContain(texto);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cerrar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(espia).not.toHaveBeenCalled();
  });

  it("confirmar en el diálogo cancela esa reservación", async () => {
    const espia = responde(200, { devuelta: true });
    pantalla([reserva]);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar clase" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar clase" }));
    await vi.waitFor(() => expect(String(espia.mock.calls[0]?.[0])).toContain("/yo/reservaciones/r1/cancelar"));
  });

  it("estados de las tarjetas y sección «Anteriores»", () => {
    pantalla([
      { ...reserva, cambioDeHorario: true },
      { ...reserva, id: "r2", disciplina: "Spinning", estado: "CLASE_CANCELADA", porVenir: false, puedeCancelar: false },
    ]);
    expect(screen.getByText("Cambió de horario")).toBeTruthy();
    expect(screen.getByText("Cancelada por el gimnasio")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Anteriores" })).toBeTruthy();
  });
});
