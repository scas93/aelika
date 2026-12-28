import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { lineasCortasDeHorario, lineasDeHorario, TarjetaContacto, TarjetaRecepcion } from "./recepcion";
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

describe("contacto del inicio", () => {
  it("horario corto: días abreviados, sin cero a la izquierda ni minutos en punto", () => {
    const h = semana();
    h.sabado = { abierto: true, apertura: "08:00", cierre: "14:00" };
    h.domingo = { abierto: true, apertura: "00:00", cierre: "09:30" };
    expect(lineasCortasDeHorario(h)).toEqual(["Lun a vie · 6 a 21 h", "Sáb · 8 a 14 h", "Dom · 0 a 9:30 h"]);
    h.miercoles = { abierto: false, apertura: null, cierre: null };
    expect(lineasCortasDeHorario(h).slice(0, 2)).toEqual(["Lun y mar · 6 a 21 h", "Jue y vie · 6 a 21 h"]);
  });

  it("con todo: mapa, horario y botón para llamar", () => {
    render(<TarjetaContacto datos={{ ubicacion: "Av. Uno 1 & 2, Gdl", telefono: "5512345678", horario: semana() }} />);
    const mapa = screen.getByRole("link", { name: /Ver en mapa/ });
    expect(mapa.getAttribute("href")).toBe("https://www.google.com/maps/search/?api=1&query=Av.%20Uno%201%20%26%202%2C%20Gdl");
    expect(mapa.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("region", { name: "Contacto" }).textContent).toContain("Lun a vie · 6 a 21 h");
    // En el inicio solo la calle y el número.
    expect(screen.getByText("Av. Uno 1 & 2")).toBeTruthy();
    expect(screen.queryByText("Av. Uno 1 & 2, Gdl")).toBeNull();
    expect(screen.getByRole("link", { name: "Llamar a recepción" }).getAttribute("href")).toBe("tel:+525512345678");
  });

  it("cada dato sale solo si existe", () => {
    render(<TarjetaContacto datos={{ ubicacion: null, telefono: "5512345678", horario: null }} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByText("Recepción")).toBeNull();
    cleanup();
    render(<TarjetaContacto datos={{ ubicacion: "Calle 1", telefono: null, horario: horarioSemanaVacio() }} />);
    expect(screen.queryByRole("link", { name: "Llamar a recepción" })).toBeNull();
    expect(screen.queryByText("Recepción")).toBeNull();
  });

  it("sin ningún dato no se pinta nada", () => {
    const { container } = render(<TarjetaContacto datos={{ ubicacion: null, telefono: null, horario: null }} />);
    expect(container.innerHTML).toBe("");
  });
});
