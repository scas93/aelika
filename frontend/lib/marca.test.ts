import { describe, expect, it } from "vitest";
import { colorDeMarca, iniciales } from "./marca";

describe("marca", () => {
  it("color por defecto: Tinta", () => {
    for (const v of [null, undefined, "", "VERDE", "azul"]) expect(colorDeMarca(v)).toBe("TINTA");
    expect(colorDeMarca("ROSA")).toBe("ROSA");
  });

  it("iniciales", () => {
    const casos = { "Panadería La Espiga": "LE", "Carnicería Lira": "CL", Banetto: "B", "Tacos de la Esquina": "LE", "Flores y Regalos Ana": "FR", "  ": "" };
    for (const [nombre, esperado] of Object.entries(casos)) expect(iniciales(nombre)).toBe(esperado);
  });
});
