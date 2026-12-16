import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

let usuario: { id: string; nombre: string; email: string; rol: string; tenantId: string; tenant: Record<string, unknown> };
const logout = vi.fn();
const sesionVacia = () => ({ user: usuario, token: "t", logout });
vi.mock("@/lib/session-context", () => ({
  useSession: () => sesionVacia(),
  SessionProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({}),
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

// Cualquier llamada a la API (resumen, clientes, avisos…) queda pendiente: lo que importa es qué pantalla se arma.
const pendiente = () => new Promise(() => undefined);
const llamadasApi = vi.fn(pendiente);
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const fetches = Object.fromEntries(Object.keys(actual).filter((k) => k.startsWith("fetch")).map((k) => [k, (...a: unknown[]) => llamadasApi(...(a as []))]));
  return { ...actual, ...fetches };
});

const { default: Layout } = await import("./layout");
const { default: InicioPage } = await import("./page");
const { default: AjustesPage } = await import("./ajustes/page");
const { default: AdopcionPage } = await import("./adopcion/page");
const { default: ReglaForm } = await import("./notificaciones/regla-form");
const { default: ClientesPage } = await import("./clientes/page");
const { default: CatalogoPage } = await import("./catalogo/page");
const { default: DiasPage } = await import("./ajustes/dias-sin-entrega/page");
const { default: EnviosPage } = await import("./ajustes/envios/page");
const { default: CodigosPage } = await import("./ajustes/codigos-descuento/page");
const { default: PedidosB2bAjustesPage } = await import("./ajustes/pedidos-b2b/page");
const { default: PagosPage } = await import("./ajustes/pagos/page");
const { default: NotifAjustesPage } = await import("./ajustes/notificaciones/page");
const { default: NotificacionesPage } = await import("./notificaciones/page");

const AVISO = "Tu tipo de negocio todavía no está habilitado en el panel.";

function conTipo(tipoStorefront: string, rol = "DUENO") {
  usuario = {
    id: "u1",
    nombre: "Ana",
    email: "ana@x.mx",
    rol,
    tenantId: "t1",
    tenant: { nombre: "Somara", tipoStorefront, slug: "somara", modulosDesactivados: [], ubicacion: null, estadoTienda: "PUBLICADA", publicadaAt: null, cuenta: {} },
  };
}

beforeEach(() => {
  llamadasApi.mockClear();
  logout.mockClear();
});
afterEach(cleanup);

describe("negocio de tipo desconocido", () => {
  beforeEach(() => conTipo("TIPO_FUTURO"));

  it("el layout muestra solo el aviso y «Cerrar sesión»: sin menú, encabezado de sección ni el contenido de la página", () => {
    render(
      <Layout>
        <p>CONTENIDO DE LA PAGINA</p>
      </Layout>,
    );
    expect(screen.getByText(AVISO)).toBeTruthy();
    expect(screen.queryByText("CONTENIDO DE LA PAGINA")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByText("Pedidos")).toBeNull();
    expect(screen.queryByText("Ajustes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  const PAGINAS: [string, () => React.ReactElement][] = [
    ["inicio", () => <InicioPage />],
    ["Ajustes (grupos)", () => <AjustesPage />],
    ["Adopción", () => <AdopcionPage />],
    ["formulario de reglas de notificaciones", () => <ReglaForm categoriaFija="MARKETING" onSubmit={async () => undefined} onCancel={() => undefined} />],
    ["clientes", () => <ClientesPage />],
    ["catálogo", () => <CatalogoPage />],
    ["Ajustes · días cerrados / sin entrega", () => <DiasPage />],
    ["Ajustes · envíos", () => <EnviosPage />],
    ["Ajustes · códigos de descuento", () => <CodigosPage />],
    ["Ajustes · pedidos de mayoreo", () => <PedidosB2bAjustesPage />],
    ["Ajustes · pagos", () => <PagosPage />],
    ["Ajustes · notificaciones", () => <NotifAjustesPage />],
    ["notificaciones (reglas)", () => <NotificacionesPage />],
  ];

  it.each(PAGINAS)("%s: aviso de «no habilitado» y ninguna llamada a la API", (_nombre, pagina) => {
    render(pagina());
    expect(screen.getByText(AVISO)).toBeTruthy();
    expect(llamadasApi).not.toHaveBeenCalled();
  });

  it("Ajustes no muestra ningún grupo ni tarjeta", () => {
    render(<AjustesPage />);
    for (const grupo of ["Negocio", "Administración", "Envíos", "Pedidos B2B"]) expect(screen.queryByText(grupo)).toBeNull();
  });
});

describe("tipos conocidos: el panel de siempre", () => {
  for (const tipo of ["RETAIL_B2C", "RETAIL_B2B", "HOTEL"]) {
    it(`${tipo}: el layout arma menú y contenido, sin el aviso`, () => {
      conTipo(tipo);
      render(
        <Layout>
          <p>CONTENIDO DE LA PAGINA</p>
        </Layout>,
      );
      expect(screen.getByText("CONTENIDO DE LA PAGINA")).toBeTruthy();
      expect(screen.getByRole("navigation")).toBeTruthy();
      expect(screen.queryByText(AVISO)).toBeNull();
    });
  }

  // Grupos y tarjetas de Ajustes tal como las mostraba el panel antes del blindaje.
  const AJUSTES: Record<string, string[]> = {
    RETAIL_B2C: ["Negocio", "Administración", "Envíos", "Canales de notificación"],
    RETAIL_B2B: ["Negocio", "Administración", "Canales de notificación", "Pedidos B2B"],
    HOTEL: ["Negocio", "Administración", "Envíos", "Canales de notificación"],
  };
  it.each(Object.entries(AJUSTES))("%s: Ajustes muestra los mismos grupos", (tipo, grupos) => {
    conTipo(tipo);
    render(<AjustesPage />);
    const titulos = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(titulos).toEqual(grupos);
    expect(screen.queryByText(AVISO)).toBeNull();
  });

  it("mayoreo: Adopción sigue disponible para el Admin; menudeo y hotel conservan su mensaje de siempre", () => {
    conTipo("RETAIL_B2B");
    render(<AdopcionPage />);
    expect(screen.queryByText(AVISO)).toBeNull();
    expect(screen.queryByText("Solo el Admin de un negocio de mayoreo puede ver Adopción.")).toBeNull();
    cleanup();
    for (const tipo of ["RETAIL_B2C", "HOTEL"]) {
      conTipo(tipo);
      render(<AdopcionPage />);
      expect(screen.getByText("Solo el Admin de un negocio de mayoreo puede ver Adopción.")).toBeTruthy();
      cleanup();
    }
  });
});
