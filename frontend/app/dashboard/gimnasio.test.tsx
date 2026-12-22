import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { getNavItems } from "./nav-items";
import { decisionTienda, prefijoStorefront } from "@/lib/tipos-negocio";
import { destinoPorDefectoTrasLogin } from "@/lib/destino-login";
import type { Role } from "@/lib/api";

let usuario: { id: string; nombre: string; email: string; rol: string; tenantId: string; tenant: Record<string, unknown> };
let ruta = "/dashboard";
vi.mock("@/lib/session-context", () => ({
  useSession: () => ({ user: usuario, token: "t", logout: vi.fn() }),
  SessionProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("next/navigation", async (original) => ({
  redirect: (await original<typeof import("next/navigation")>()).redirect,
  usePathname: () => ruta,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({}),
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const llamadasApi = vi.fn(() => new Promise(() => undefined));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const fetches = Object.fromEntries(Object.keys(actual).filter((k) => k.startsWith("fetch")).map((k) => [k, llamadasApi]));
  // El número de «Pendientes» del menú y de «Hoy» no son datos de la pantalla: va aparte.
  return { ...actual, ...fetches, fetchSolicitudesResumen: vi.fn(() => new Promise(() => undefined)) };
});

const { default: Layout } = await import("./layout");
const { default: InicioPage } = await import("./page");
const { default: CatalogoPage } = await import("./catalogo/page");
const { default: PaquetesPage } = await import("./gimnasio/ajustes/paquetes/page");
const { default: ClasesPage } = await import("./gimnasio/clases/page");
const { default: PagosGimPage } = await import("./gimnasio/pagos/page");
const { default: AjustesGimPage } = await import("./gimnasio/ajustes/negocio/page");
const { default: IndiceAjustesPage } = await import("./gimnasio/ajustes/page");
const { default: UsuariosPage } = await import("./gimnasio/ajustes/usuarios/page");

const ROLES: Role[] = ["OPERADOR", "GERENTE", "DUENO"];
const comoGimnasio = (rol: Role) => {
  usuario = { id: "u", nombre: "Ana", email: "a@b.mx", rol, tenantId: "t", tenant: { nombre: "Gimnasio Prueba", tipoStorefront: "GIMNASIO", slug: "gym", modulosDesactivados: [] } };
};

beforeEach(() => {
  ruta = "/dashboard";
  llamadasApi.mockClear();
});
afterEach(cleanup);

describe("panel de un gimnasio", () => {
  const MENU: Record<Role, string[]> = {
    OPERADOR: ["Hoy", "Socios", "Pendientes"],
    GERENTE: ["Hoy", "Clases", "Socios", "Pendientes", "Pagos", "Ajustes"],
    DUENO: ["Hoy", "Clases", "Socios", "Pendientes", "Pagos", "Ajustes"],
  };
  it.each(ROLES)("%s: ve solo su menú, en computadora y en teléfono", (rol) => {
    expect(getNavItems(rol, "GIMNASIO").map((i) => i.label)).toEqual(MENU[rol]);
    comoGimnasio(rol);
    render(<Layout><p>x</p></Layout>);
    // El mismo menú lateral del resto del panel (en teléfono es un cajón): es la única navegación, sin barra inferior.
    const menus = screen.getAllByRole("navigation");
    expect(menus).toHaveLength(1);
    expect([...menus[0].querySelectorAll("a")].map((a) => a.textContent)).toEqual(MENU[rol]);
    expect(screen.getByRole("button", { name: "Abrir menú" })).toBeTruthy();
    expect(destinoPorDefectoTrasLogin("GIMNASIO", rol)).toBe("/dashboard");
  });

  // Además de las clases: el Dueño consulta Stripe (5a); Gerente y Dueño, los reembolsos automáticos (5a) y las disputas (5b); el Operador solo las clases.
  const LLAMADAS_HOY: Record<Role, number> = { OPERADOR: 1, GERENTE: 3, DUENO: 4 };
  it.each(ROLES)("%s: su inicio es «Hoy» y solo pide lo que le toca", (rol) => {
    comoGimnasio(rol);
    render(<Layout><InicioPage /></Layout>);
    expect(screen.getByRole("heading", { level: 1, name: "Hoy" })).toBeTruthy();
    expect(llamadasApi).toHaveBeenCalledTimes(LLAMADAS_HOY[rol]);
  });

  it.each([
    ["OPERADOR", PaquetesPage],
    ["OPERADOR", ClasesPage],
    ["OPERADOR", PagosGimPage],
    ["OPERADOR", IndiceAjustesPage],
    ["GERENTE", AjustesGimPage],
    ["GERENTE", UsuariosPage],
  ] as const)("%s no monta la pantalla que no le toca ni pide sus datos", (rol, Pagina) => {
    comoGimnasio(rol);
    render(<Pagina />);
    expect(screen.getByText("No tienes permiso para ver esta sección.")).toBeTruthy();
    expect(llamadasApi).not.toHaveBeenCalled();
  });

  it.each([
    ["GERENTE", ["Paquetes"]],
    ["DUENO", ["Negocio", "Paquetes", "Pagos", "Usuarios"]],
  ] as const)("%s: en Ajustes ve solo sus submódulos", (rol, submodulos) => {
    comoGimnasio(rol);
    render(<IndiceAjustesPage />);
    const tarjetas = screen.getAllByRole("link");
    expect(tarjetas.map((a) => a.getAttribute("href"))).toEqual(submodulos.map((s) => `/dashboard/gimnasio/ajustes/${s.toLowerCase()}`));
    expect(llamadasApi).not.toHaveBeenCalled();
  });

  it.each(["paquetes", "usuarios"])("la ruta anterior de %s lleva a su lugar en Ajustes", async (seccion) => {
    const { default: Anterior } = await import(`./gimnasio/${seccion}/page`);
    expect(() => Anterior()).toThrow(expect.objectContaining({ digest: expect.stringContaining(`/dashboard/gimnasio/ajustes/${seccion}`) }));
  });

  it("un negocio de menudeo no abre las pantallas del gimnasio", () => {
    comoGimnasio("DUENO");
    usuario.tenant.tipoStorefront = "RETAIL_B2C";
    ruta = "/dashboard/gimnasio/paquetes";
    render(<Layout><p>pantalla de gimnasio</p></Layout>);
    expect(screen.queryByText("pantalla de gimnasio")).toBeNull();
    expect(screen.getByText("Esta sección no está habilitada para tu tipo de negocio.")).toBeTruthy();
  });

  it.each(["/dashboard/pedidos", "/dashboard/catalogo", "/dashboard/ajustes", "/dashboard/ajustes/equipo", "/dashboard/lealtad", "/dashboard/pagos"])(
    "%s no se monta: sección no habilitada, con el menú puesto",
    (cerrada) => {
      comoGimnasio("DUENO");
      ruta = cerrada;
      render(<Layout><p>pantalla de menudeo</p></Layout>);
      expect(screen.queryByText("pantalla de menudeo")).toBeNull();
      expect(screen.getByText("Esta sección no está habilitada para tu tipo de negocio.")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Volver al inicio" })).toBeTruthy();
      expect(llamadasApi).not.toHaveBeenCalled();
    },
  );

  it("una pantalla de menudeo tampoco se arma si se monta sola", () => {
    comoGimnasio("DUENO");
    render(<CatalogoPage />);
    expect(screen.getByText("Esta sección no está habilitada para tu tipo de negocio.")).toBeTruthy();
    expect(llamadasApi).not.toHaveBeenCalled();
  });

  it("la tienda pública no sirve ninguna pantalla de menudeo ni mayoreo", () => {
    expect(decisionTienda("GIMNASIO")).toBe("no-disponible");
    expect(prefijoStorefront("GIMNASIO")).toBe("/tienda");
  });
});
