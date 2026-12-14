import { describe, expect, it } from "vitest";
import { ANTICIPACIONES, errorDeDia, horarioInicial, horarioValido, horizontesPermitidos } from "./reglas-venta";

describe("reglas de venta", () => {
  it("horario inicial: lunes a sábado 9 a 18, domingo cerrado", () => {
    const h = horarioInicial();
    expect(h.sabado).toEqual({ abierto: true, apertura: "09:00", cierre: "18:00" });
    expect(h.domingo.abierto).toBe(false);
    expect(horarioValido(h)).toBe(true);
  });

  it("el cierre debe ser después de la apertura; un día cerrado no se revisa", () => {
    for (const cierre of ["09:00", "08:00", "00:00"]) expect(errorDeDia({ abierto: true, apertura: "09:00", cierre })).toContain("posterior a las 09:00");
    expect(errorDeDia({ abierto: false, apertura: null, cierre: null })).toBeNull();
  });

  it("opciones de anticipación y horizonte", () => {
    expect(ANTICIPACIONES.map((a) => a.minutos)).toEqual([120, 240, 1440, 2880]);
    for (const a of ANTICIPACIONES) expect(horizontesPermitidos(a.minutos)).toEqual([7, 15, 30]);
    expect(horizontesPermitidos(10 * 1440)).toEqual([15, 30]);
  });
});
