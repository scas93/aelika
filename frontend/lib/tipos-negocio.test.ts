import { describe, it, expect } from "vitest";
import { decisionTienda, esTipoConocido, prefijoStorefront, TIPOS_CONOCIDOS } from "./tipos-negocio";
import { destinoPorDefectoTrasLogin } from "./destino-login";

describe("tipos de negocio conocidos", () => {
  it("menudeo, mayoreo y hotel son conocidos; cualquier otro valor (o ausencia) no", () => {
    expect([...TIPOS_CONOCIDOS]).toEqual(["RETAIL_B2C", "RETAIL_B2B", "HOTEL"]);
    for (const t of TIPOS_CONOCIDOS) expect(esTipoConocido(t)).toBe(true);
    for (const t of ["TIPO_FUTURO", "", "retail_b2c", null, undefined, 3]) expect(esTipoConocido(t)).toBe(false);
  });
});

describe("tienda pública: decisión según el tipo", () => {
  it("mayoreo va a su portal; menudeo y hotel siguen como hoy; un desconocido no está disponible", () => {
    expect(decisionTienda("RETAIL_B2B")).toBe("mayoreo");
    expect(decisionTienda("RETAIL_B2C")).toBe("menudeo");
    expect(decisionTienda("HOTEL")).toBe("menudeo");
    expect(decisionTienda("TIPO_FUTURO")).toBe("no-disponible");
    expect(decisionTienda(undefined)).toBe("no-disponible");
  });
});

describe("proxy de la tienda: prefijo", () => {
  it("solo mayoreo va a /mayoreo; «no se pudo determinar» (null), un desconocido, menudeo y hotel van a /tienda", () => {
    expect(prefijoStorefront("RETAIL_B2B")).toBe("/mayoreo");
    for (const t of ["RETAIL_B2C", "HOTEL", "TIPO_FUTURO", null]) expect(prefijoStorefront(t)).toBe("/tienda");
  });
});

describe("destino tras iniciar sesión", () => {
  it("conserva el de siempre en los tres tipos conocidos", () => {
    expect(destinoPorDefectoTrasLogin("RETAIL_B2B", "OPERADOR")).toBe("/dashboard");
    expect(destinoPorDefectoTrasLogin("RETAIL_B2B", "DUENO")).toBe("/dashboard");
    expect(destinoPorDefectoTrasLogin("RETAIL_B2C", "OPERADOR")).toBe("/dashboard/pedidos");
    expect(destinoPorDefectoTrasLogin("RETAIL_B2C", "GERENTE")).toBe("/dashboard");
    expect(destinoPorDefectoTrasLogin("HOTEL", "OPERADOR")).toBe("/dashboard/pedidos");
    expect(destinoPorDefectoTrasLogin("HOTEL", "DUENO")).toBe("/dashboard");
  });

  it("un tipo desconocido va a Inicio (pantalla «no habilitado»), sea cual sea su rol", () => {
    for (const rol of ["OPERADOR", "GERENTE", "DUENO"]) expect(destinoPorDefectoTrasLogin("TIPO_FUTURO", rol)).toBe("/dashboard");
  });
});
