import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { lineasDeHorario, TarjetaRecepcion } from "./recepcion";
import { horarioSemanaVacio } from "@/lib/api";

afterEach(cleanup);

const semana = () => {
  const h = horarioSemanaVacio();
  for (const d of ["lunes", "martes", "miercoles", "jueves", "viernes"] as const) h[d] = { abierto: true, apertura: "06:00", cierre: "21:00" };
  return h;
};

describe("horario de recepción", () => {
  it("une los días seguidos con las mismas horas y omite los cerrados", () => {
    const h = semana();
    h.sabado = { abierto: true, apertura: "08:00", cierre: "14:00" };
    expect(lineasDeHorario(h)).toEqual(["Lunes a viernes, 06:00 a 21:00", "Sábado, 08:00 a 14:00"]);
    h.miercoles = { abierto: false, apertura: null, cierre: null };
    expect(lineasDeHorario(h).slice(0, 2)).toEqual(["Lunes y martes, 06:00 a 21:00", "Jueves y viernes, 06:00 a 21:00"]);
    expect(lineasDeHorario(horarioSemanaVacio())).toEqual([]);
    expect(lineasDeHorario(null)).toEqual([]);
  });

  it("la tarjeta solo pinta los renglones con dato", () => {
    render(<TarjetaRecepcion gimnasio="Gym Uno" datos={{ ubicacion: null, telefono: "5512345678", horario: null }} />);
    expect(screen.getByText("Recepción de Gym Uno")).toBeTruthy();
    expect(screen.getByText("Teléfono")).toBeTruthy();
    expect(screen.queryByText("Horario")).toBeNull();
  });
});
