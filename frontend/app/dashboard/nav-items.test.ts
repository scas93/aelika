import { describe, it, expect } from "vitest";
import type { Role } from "@/lib/api";
import { getNavItems } from "./nav-items";

const quitarPrefijo = (hrefs: string[]) => hrefs.map((h) => h.replace("/dashboard", "~"));
const menu = (tipo: string, rol: Role, mods: string[] = []) => quitarPrefijo(getNavItems(rol, tipo, mods).map((i) => i.href));

// Valores tomados del menú que el panel mostraba ANTES del blindaje de tipos desconocidos (comparados uno a uno con el código anterior).
const ESPERADO: Record<string, Record<Role, string[]>> = {
  RETAIL_B2C: {
    OPERADOR: ["~/pedidos", "~/pedidos/historico", "~/pagos", "~/lealtad"],
    GERENTE: ["~", "~/pedidos", "~/pedidos/historico", "~/pagos", "~/catalogo", "~/mi-liga", "~/clientes", "~/lealtad", "~/ajustes"],
    DUENO: ["~", "~/pedidos", "~/pedidos/historico", "~/pagos", "~/catalogo", "~/mi-liga", "~/clientes", "~/lealtad", "~/notificaciones", "~/ajustes"],
  },
  RETAIL_B2B: {
    OPERADOR: ["~", "~/pedidos-b2b", "~/pedidos-b2b/dia", "~/pedidos-b2b/historico", "~/lealtad"],
    GERENTE: ["~", "~/pedidos-b2b", "~/pedidos-b2b/dia", "~/pedidos-b2b/historico", "~/catalogo", "~/clientes", "~/lealtad", "~/ajustes"],
    DUENO: ["~", "~/pedidos-b2b", "~/pedidos-b2b/dia", "~/pedidos-b2b/historico", "~/catalogo", "~/clientes", "~/adopcion", "~/lealtad", "~/notificaciones", "~/ajustes"],
  },
  HOTEL: {
    OPERADOR: ["~/pedidos", "~/pedidos/historico", "~/pagos", "~/lealtad"],
    GERENTE: ["~", "~/pedidos", "~/pedidos/historico", "~/pagos", "~/catalogo", "~/clientes", "~/lealtad", "~/ajustes"],
    DUENO: ["~", "~/pedidos", "~/pedidos/historico", "~/pagos", "~/catalogo", "~/clientes", "~/lealtad", "~/notificaciones", "~/ajustes"],
  },
};

describe("menú de navegación del panel por tipo de negocio", () => {
  for (const [tipo, porRol] of Object.entries(ESPERADO)) {
    for (const [rol, hrefs] of Object.entries(porRol)) {
      it(`${tipo} · ${rol}: el menú de siempre`, () => {
        expect(menu(tipo, rol as Role)).toEqual(hrefs);
      });
    }
  }

  it("hotel conserva el menú de menudeo (sin «Mi liga y QR»)", () => {
    expect(menu("HOTEL", "DUENO")).toEqual(menu("RETAIL_B2C", "DUENO").filter((h) => h !== "~/mi-liga"));
  });

  it("un tipo desconocido no ve ninguna sección, con ningún rol ni módulos apagados", () => {
    for (const rol of ["OPERADOR", "GERENTE", "DUENO"] as Role[]) {
      expect(menu("TIPO_FUTURO", rol)).toEqual([]);
      expect(menu("TIPO_FUTURO", rol, ["LEALTAD", "CODIGOS_DESCUENTO"])).toEqual([]);
    }
  });

  it("módulos apagados siguen quitando su sección en los tipos conocidos", () => {
    expect(menu("RETAIL_B2C", "DUENO", ["LEALTAD"])).not.toContain("~/lealtad");
  });
});
