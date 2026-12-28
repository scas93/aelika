import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { InicioSocio, MiPaquete } from "./socio";
import type { ReservacionSocio, Socio } from "@/lib/gimnasio-tienda-api";

const paquete = { nombre: "Paquete 8 Clases", ilimitado: false, clasesRestantes: 5, clasesTotales: 8, venceEl: "2027-01-14", vigenciaExtendida: false };
const reserva: ReservacionSocio = {
  id: "r1", claseId: "c1", disciplina: "Full Body · 3 kg", instructor: "Regina", fecha: "2026-12-30", hora: "06:00", estado: "ACTIVA",
  cambioDeHorario: false, canceladaPorElGimnasio: false, puedeCancelar: true, marcada: false, devolveria: true,
  inicio: "2026-12-30T12:00:00Z", porVenir: true,
};
const socio: Socio = {
  nombre: "Santiago Castro", hoy: "2026-12-28", horasCancelacion: 12, estadoPaquete: "ACTIVO", tuvoPaquete: false, puedeReservar: true,
  reservaHasta: "2027-01-04", enCola: null, reservaciones: [reserva], paquete,
};
const sinPaquete: Partial<Socio> = { paquete: null, estadoPaquete: "SIN_PAQUETE", puedeReservar: false, reservaciones: [] };
const solicitud: Socio["solicitud"] = {
  id: "s1", paqueteId: "p8", paquete: "Paquete 8 Clases", precio: "1520.00", clases: 8, vigenciaDias: 30, pidioEl: "2026-12-28",
  pagarAntesDel: "2026-12-30", estado: "PENDIENTE",
};
const textos = { sinPaquete: "Para reservar necesitas un paquete vigente.", menu: "Precios", otro: "" };

const ir = vi.fn();
const inicio = (s: Partial<Socio> = {}) => render(<InicioSocio socio={{ ...socio, ...s }} textos={textos} ir={ir} />);
const tarjeta = () => screen.getByRole("region", { name: "Tu paquete" });
const tramos = () => tarjeta().querySelectorAll('[data-barra="tramos"] > span');
const libres = () => tarjeta().querySelectorAll("[data-libre]").length;

afterEach(() => {
  cleanup();
  ir.mockClear();
});

describe("tarjeta del paquete en el inicio", () => {
  it("con saldo: Activo, saldo, tramos, vigencia, sin botón, y abre el detalle", () => {
    inicio();
    expect(tarjeta().textContent).toContain("Paquete 8 Clases");
    expect(tarjeta().textContent).toContain("Activo");
    expect(tarjeta().textContent).toContain("de 8 clases disponibles");
    expect(tarjeta().textContent).toContain("Vence el 14 de enero de 2027");
    expect(tramos()).toHaveLength(8);
    expect(libres()).toBe(5);
    expect(screen.queryByRole("button", { name: /Comprar otro|Ver paquetes|Ver solicitud/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver mi paquete" }));
    expect(ir).toHaveBeenLastCalledWith("paquete");
    expect(screen.queryByRole("button", { name: /Mi paquete Saldo/ })).toBeNull();
  });

  it.each([
    ["sin reservaciones", { estadoPaquete: "SIN_CLASES" as const, reservaciones: [] }],
    ["con una reservación por venir (el servidor aún lo da activo)", { estadoPaquete: "ACTIVO" as const }],
  ])("saldo 0 %s: «Sin clases» y «Comprar otro paquete»", (_, s) => {
    inicio({ ...s, puedeReservar: false, paquete: { ...paquete, clasesRestantes: 0 } });
    expect(tarjeta().textContent).toContain("Sin clases");
    expect(tarjeta().textContent).not.toContain("Activo");
    expect(tarjeta().textContent).toContain("Ya usaste tus clases. Vence el 14 de enero de 2027.");
    fireEvent.click(screen.getByRole("button", { name: "Comprar otro paquete" }));
    expect(ir).toHaveBeenLastCalledWith("paquetes");
  });

  it("sin paquete y caducado", () => {
    inicio(sinPaquete);
    expect(tarjeta().textContent).toContain("Aún no tienes un paquete");
    expect(screen.getByRole("button", { name: "Ver paquetes" })).toBeTruthy();
    cleanup();
    inicio({ ...sinPaquete, estadoPaquete: "VENCIDO", tuvoPaquete: true });
    expect(tarjeta().textContent).toContain("Caducado");
    expect(tarjeta().textContent).toContain("Tu paquete venció. Para reservar necesitas un paquete vigente.");
    expect(screen.getByRole("button", { name: "Comprar paquete" })).toBeTruthy();
  });

  it("solicitud pendiente: «Pendiente de pago» y «Ver solicitud»", () => {
    inicio({ ...sinPaquete, solicitud });
    expect(tarjeta().textContent).toContain("Pendiente de pago");
    expect(tarjeta().textContent).toContain("Págalo en recepción a más tardar el 30 de diciembre de 2026");
    fireEvent.click(screen.getByRole("button", { name: "Ver solicitud" }));
    expect(ir).toHaveBeenLastCalledWith("paquetes");
  });

  it("con uno en cola lo dice y, sin clases, no ofrece comprar otro", () => {
    inicio({ paquete: { ...paquete, clasesRestantes: 0 }, enCola: { nombre: "12 Clases", clases: 12, vigenciaDias: 30, empiezaComoMaximoEl: "2027-01-15" } });
    expect(tarjeta().textContent).toContain("Siguiente: 12 Clases · se activa a más tardar el 15 de enero de 2027");
    expect(screen.queryByRole("button", { name: "Comprar otro paquete" })).toBeNull();
  });

  it("con muchas clases la barra es continua; ilimitado no lleva barra", () => {
    inicio({ paquete: { ...paquete, clasesTotales: 50, clasesRestantes: 40 } });
    expect(tarjeta().querySelector('[data-barra="continua"]')).toBeTruthy();
    cleanup();
    inicio({ paquete: { ...paquete, ilimitado: true, clasesTotales: null, clasesRestantes: null } });
    expect(tarjeta().textContent).toContain("Ilimitado");
    expect(tarjeta().querySelector("[data-barra]")).toBeNull();
  });
});

describe("próxima clase y detalle", () => {
  it("la próxima clase lleva a Mis reservaciones; sin ninguna, invita a reservar solo si puede", () => {
    inicio();
    const b = screen.getByRole("button", { name: /Tu próxima clase: Full Body/ });
    expect(b.parentElement!.textContent).toContain("30");
    expect(b.parentElement!.textContent).toContain("6:00 · Instructor Regina");
    fireEvent.click(b);
    expect(ir).toHaveBeenLastCalledWith("reservaciones");
    cleanup();
    inicio({ reservaciones: [] });
    fireEvent.click(screen.getByRole("button", { name: "Reservar una clase" }));
    expect(ir).toHaveBeenLastCalledWith("reservar");
    cleanup();
    inicio(sinPaquete);
    expect(screen.queryByRole("button", { name: "Reservar una clase" })).toBeNull();
  });

  it("«Mi paquete» usa la misma tarjeta y solo repite «Ver paquetes» si no trae botón", () => {
    render(<MiPaquete socio={socio} textos={textos} onAtras={vi.fn()} ir={ir} />);
    expect(tarjeta().textContent).toContain("de 8 clases disponibles");
    expect(screen.getAllByRole("button", { name: "Ver paquetes" })).toHaveLength(1);
    cleanup();
    render(<MiPaquete socio={{ ...socio, ...sinPaquete }} textos={textos} onAtras={vi.fn()} ir={ir} />);
    expect(screen.getAllByRole("button", { name: "Ver paquetes" })).toHaveLength(1);
  });
});
