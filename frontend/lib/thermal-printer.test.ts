import { describe, it, expect } from "vitest";
import { buildComandaBytes, importeLineaItem, precioLineaItem, type ComandaContext } from "./thermal-printer";
import type { Order } from "./api";

const ctx: ComandaContext = {
  nombreNegocio: "Entredós",
  ubicacionNegocio: null,
  nombrePuntoEnvio: undefined,
  impresoPor: { nombre: "Ana", rol: "OPERADOR" },
};

type ItemPrueba = {
  nombreProducto: string;
  nota?: string | null;
  precioUnitario?: string;
  cantidad?: number;
  modificadores?: { nombreGrupo: string; nombre: string; precioAdicional: string }[];
};

function pedido(items: ItemPrueba[]): Order {
  return {
    id: "o1",
    folio: "7",
    clienteNombre: "Luis",
    clienteTelefono: "5555555555",
    metodoEntrega: "RECOGER",
    horaRecogidaTipo: "LO_ANTES_POSIBLE",
    horaRecogida: null,
    metodoPago: "EFECTIVO",
    descuentoTotal: "0",
    total: "100",
    notas: null,
    createdAt: "2026-10-21T16:00:00.000Z",
    items: items.map((i, n) => ({ id: `i${n}`, productId: `p${n}`, cantidad: 1, precioUnitario: "50", ...i })),
  } as unknown as Order;
}

const texto = (o: Order) => new TextDecoder("latin1").decode(buildComandaBytes(o, ctx));

describe("Comanda WebUSB: nota por producto", () => {
  it("imprime la nota debajo de su línea y no marca las que no tienen", () => {
    const t = texto(pedido([{ nombreProducto: "Latte", nota: "Extra caliente" }, { nombreProducto: "Pan" }]));
    expect(t).toContain(">> Extra caliente");
    expect(t.indexOf("Latte")).toBeLessThan(t.indexOf(">> Extra caliente"));
    expect(t.indexOf(">> Extra caliente")).toBeLessThan(t.indexOf("Pan"));
    expect(t.match(/>>/g)).toHaveLength(1);
  });

  it("sin nota por línea, los bytes son idénticos a los de un pedido cuyos ítems no traen el campo", () => {
    const sinCampo = buildComandaBytes(pedido([{ nombreProducto: "Latte" }]), ctx);
    const nula = buildComandaBytes(pedido([{ nombreProducto: "Latte", nota: null }]), ctx);
    const vacia = buildComandaBytes(pedido([{ nombreProducto: "Latte", nota: "" }]), ctx);
    expect(Array.from(nula)).toStrictEqual(Array.from(sinCampo));
    expect(Array.from(vacia)).toStrictEqual(Array.from(sinCampo));
    expect(texto(pedido([{ nombreProducto: "Latte" }]))).not.toContain(">>");
  });
});

describe("Comanda: importe de línea con modificadores", () => {
  const blondie = {
    nombreProducto: "Blondie de Lotus",
    precioUnitario: "38",
    modificadores: [{ nombreGrupo: "Presentación", nombre: "10 Piezas", precioAdicional: "272" }],
  };

  it("suma los extras al precio de lista y multiplica por la cantidad", () => {
    expect(importeLineaItem({ ...blondie, id: "i", productId: "p", cantidad: 1 })).toBe(310);
    expect(precioLineaItem({ ...blondie, id: "i", productId: "p", cantidad: 2 })).toBe("$620.00");
  });

  it("sin modificadores (o sin el campo) queda como cantidad × precio", () => {
    expect(precioLineaItem({ id: "i", productId: "p", nombreProducto: "Pan", precioUnitario: "30.5", cantidad: 2 })).toBe("$61.00");
    expect(
      precioLineaItem({ id: "i", productId: "p", nombreProducto: "Pan", precioUnitario: "30.5", cantidad: 2, modificadores: [] }),
    ).toBe("$61.00");
  });

  it("la comanda imprime el importe con extras", () => {
    const t = texto(pedido([blondie]));
    expect(t).toContain("1x Blondie de Lotus");
    expect(t).toContain("$310.00");
    expect(t).not.toContain("$38.00");
  });
});

describe("Comanda: modificadores bajo cada producto", () => {
  const mods = [
    { nombreGrupo: "Piezas Lotus", nombre: "10 Piezas", precioAdicional: "272" },
    { nombreGrupo: "Leche", nombre: "Entera", precioAdicional: "0" },
  ];

  it("lista cada modificador (también los gratis) entre el producto y su nota", () => {
    const t = texto(pedido([{ nombreProducto: "Blondie", modificadores: mods, nota: "Sin caja" }, { nombreProducto: "Pan" }]));
    const i = (x: string) => t.indexOf(x);
    expect(i("Blondie")).toBeLessThan(i("Piezas Lotus: 10 Piezas"));
    expect(i("Piezas Lotus: 10 Piezas")).toBeLessThan(i("Leche: Entera"));
    expect(i("Leche: Entera")).toBeLessThan(i(">> Sin caja"));
    expect(i(">> Sin caja")).toBeLessThan(i("Pan"));
  });

  it("un nombre largo no se corta: se conserva completo (la impresora lo ajusta)", () => {
    const largo = { nombreGrupo: "Presentación especial de temporada", nombre: "Caja de diez piezas surtidas con relleno de lotus", precioAdicional: "0" };
    const t = texto(pedido([{ nombreProducto: "Blondie", modificadores: [largo] }]));
    // Se parte en varias líneas por palabras (ancho 56), sin perder texto.
    const aplanado = t.replace(/\n/g, " ");
    expect(aplanado).toContain("temporada: Caja de diez piezas");
    expect(aplanado).toContain("surtidas con relleno de lotus");
  });

  it("sin modificadores los bytes no cambian", () => {
    expect(Array.from(buildComandaBytes(pedido([{ nombreProducto: "Pan", modificadores: [] }]), ctx))).toStrictEqual(
      Array.from(buildComandaBytes(pedido([{ nombreProducto: "Pan" }]), ctx)),
    );
  });
});
