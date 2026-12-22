import { describe, it, expect } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { decisionTienda, esRutaDePanelGimnasio, esTipoConocido, prefijoStorefront, TIPOS_CONOCIDOS } from "./tipos-negocio";
import { SECCIONES } from "../app/dashboard/gimnasio/ajustes/secciones";
import { NAV_GIMNASIO, TITULOS_GIMNASIO } from "../app/dashboard/nav-items";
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

/** Todas las rutas (`page.tsx`) que existen bajo /dashboard/gimnasio, con `[id]` reemplazado por un valor de ejemplo. */
function rutasDelPanelGimnasio(dir = join(__dirname, "../app/dashboard/gimnasio"), prefijo = "/dashboard/gimnasio"): string[] {
  const rutas: string[] = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) rutas.push(...rutasDelPanelGimnasio(ruta, `${prefijo}/${nombre.replace(/^\[.+\]$/, "ejemplo")}`));
    else if (nombre === "page.tsx") rutas.push(prefijo);
  }
  return rutas;
}

describe("panel del gimnasio: lista de rutas permitidas", () => {
  it("cada pantalla que existe en app/dashboard/gimnasio está habilitada (si falta, el Dueño vería «no habilitado»)", () => {
    const rutas = rutasDelPanelGimnasio();
    expect(rutas.length).toBeGreaterThan(5);
    const faltan = rutas.filter((r) => !esRutaDePanelGimnasio(r));
    expect(faltan, `Agrega estas rutas a RUTAS_PANEL_GIMNASIO en lib/tipos-negocio.ts: ${faltan.join(", ")}`).toEqual([]);
  });

  it("cada entrada del menú, de los títulos y de Ajustes del gimnasio apunta a una ruta habilitada", () => {
    for (const { href } of [...NAV_GIMNASIO, ...TITULOS_GIMNASIO, ...SECCIONES]) expect(esRutaDePanelGimnasio(href), href).toBe(true);
  });

  it("Pagos es solo del Dueño", () => {
    const pagos = SECCIONES.find((s) => s.href.endsWith("/ajustes/pagos"));
    expect(pagos?.roles).toEqual(["DUENO"]);
  });
});
