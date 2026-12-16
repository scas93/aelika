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
vi.mock("next/navigation", () => ({
  usePathname: () => ruta,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({}),
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const llamadasApi = vi.fn(() => new Promise(() => undefined));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const fetches = Object.fromEntries(Object.keys(actual).filter((k) => k.startsWith("fetch")).map((k) => [k, llamadasApi]));
  return { ...actual, ...fetches };
});

const { default: Layout } = await import("./layout");
const { default: InicioPage } = await import("./page");
const { default: CatalogoPage } = await import("./catalogo/page");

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
  it.each(ROLES)("%s: el menú es solo Inicio", (rol) => {
    expect(getNavItems(rol, "GIMNASIO").map((i) => i.href)).toEqual(["/dashboard"]);
    expect(destinoPorDefectoTrasLogin("GIMNASIO", rol)).toBe("/dashboard");
  });

  it.each(ROLES)("%s: ve su inicio sin pedir datos de menudeo", (rol) => {
    comoGimnasio(rol);
    render(<Layout><InicioPage /></Layout>);
    expect(screen.getByText("Tu panel de gimnasio está en preparación.")).toBeTruthy();
    expect(llamadasApi).not.toHaveBeenCalled();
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
