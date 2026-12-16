import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// El índice de Ajustes de los comercios comparte sus tarjetas con el del gimnasio: aquí se fija lo que ve cada uno.
let usuario: { rol: string; tenant: { tipoStorefront: string; modulosDesactivados: string[] } };
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ user: usuario, token: "t" }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const { default: AjustesPage } = await import("./page");

const tarjetas = () => screen.getAllByRole("link").map((a) => a.getAttribute("href")!.replace("/dashboard/ajustes/", ""));
const grupos = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
afterEach(cleanup);

describe("índice de Ajustes de los comercios", () => {
  it.each([
    ["RETAIL_B2C", ["Negocio", "Administración", "Envíos", "Canales de notificación"], ["negocio", "equipo", "dias-sin-entrega", "facturacion", "pagos", "conexion-whatsapp", "envios", "notificaciones"]],
    ["RETAIL_B2B", ["Negocio", "Administración", "Canales de notificación", "Pedidos B2B"], ["negocio", "equipo", "facturacion", "pagos", "conexion-whatsapp", "notificaciones", "pedidos-b2b", "dias-sin-entrega", "codigos-descuento"]],
    ["HOTEL", ["Negocio", "Administración", "Envíos", "Canales de notificación"], ["negocio", "equipo", "facturacion", "pagos", "conexion-whatsapp", "envios", "notificaciones"]],
  ])("%s: el Admin ve sus grupos y tarjetas", (tipoStorefront, titulos, hrefs) => {
    usuario = { rol: "DUENO", tenant: { tipoStorefront, modulosDesactivados: [] } };
    render(<AjustesPage />);
    expect(grupos()).toEqual(titulos);
    expect(tarjetas()).toEqual(hrefs);
  });

  it("el Gerente de menudeo ve solo las suyas", () => {
    usuario = { rol: "GERENTE", tenant: { tipoStorefront: "RETAIL_B2C", modulosDesactivados: [] } };
    render(<AjustesPage />);
    expect(tarjetas()).toEqual(["negocio", "equipo", "dias-sin-entrega"]);
    expect(screen.getByText("Días cerrados")).toBeTruthy();
  });
});
