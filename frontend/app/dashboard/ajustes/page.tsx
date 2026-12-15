"use client";

import Link from "next/link";
import { useSession } from "@/lib/session-context";
import { ALL_NAV_ITEMS, etiquetaNav, moduloActivo } from "../nav-items";
import Card from "../_components/Card";
import { mensajeSinAcceso, puedeVerAjustes, puedeVerSubmodulo } from "./acceso";
import { conTipoConocido } from "../_components/TipoNoHabilitado";


// Una línea por tarjeta — los labels ya vienen de ALL_NAV_ITEMS (mismo
// título que el <h2> de cada sección), esto solo agrega el subtítulo.
const DESCRIPCIONES: Record<string, string> = {
  "/dashboard/ajustes/negocio": "Logo, color, mensaje de bienvenida, horario y ubicación",
  "/dashboard/ajustes/equipo": "Administra los usuarios que trabajan en tu negocio",
  "/dashboard/ajustes/facturacion": "Define si tus clientes pueden pedir factura",
  "/dashboard/ajustes/pagos": "Conecta Stripe para cobrar con tarjeta",
  "/dashboard/ajustes/conexion-whatsapp": "Llave del bot, webhook de Botpress y candado de frecuencia",
  "/dashboard/ajustes/envios": "Reglas de anticipación, zonas de entrega y pedido mínimo",
  "/dashboard/ajustes/pedidos-b2b": "Mínimo de piezas por pedido y rango semanal en el que aceptas pedidos",
  "/dashboard/ajustes/dias-sin-entrega": "Festivos y fechas en las que no entregas pedidos de mayoreo",
  "/dashboard/ajustes/codigos-descuento": "Códigos con % de descuento para tus pedidos de mayoreo",
  "/dashboard/ajustes/notificaciones": "Avisos por Telegram y correo cuando algo pasa con un pedido",
};

const DESCRIPCION_DIAS_CERRADOS = "Festivos y fechas en las que tu tienda no abre";
const DESCRIPCION_PAGOS_B2B = "Modalidades de cobro: a crédito o pago por adelantado";

interface Grupo {
  titulo: string;
  hrefs: string[];
}

const GRUPOS: Grupo[] = [
  { titulo: "Negocio", hrefs: ["/dashboard/ajustes/negocio", "/dashboard/ajustes/equipo"] },
  {
    titulo: "Administración",
    hrefs: [
      "/dashboard/ajustes/facturacion",
      "/dashboard/ajustes/pagos",
      "/dashboard/ajustes/conexion-whatsapp",
    ],
  },
  { titulo: "Envíos", hrefs: ["/dashboard/ajustes/envios"] },
  // Título del grupo renombrado igual que la tarjeta que contiene — "Notificaciones"
  // ya lo usa la entrada de primer nivel del sidebar (Recontacto/Seguimiento),
  // tenerlo repetido aquí al lado hubiera sido confuso (mismo motivo del
  // prompt de esta etapa para evitar la palabra en más de un lugar).
  { titulo: "Canales de notificación", hrefs: ["/dashboard/ajustes/notificaciones"] },
];

// Solo se agrega si el tenant es RETAIL_B2B — mismo gate que ya usaba la
// sección de ventana de recepción dentro de la página vieja de Configuración.
const GRUPO_PEDIDOS_B2B: Grupo = {
  titulo: "Pedidos B2B",
  hrefs: [
    "/dashboard/ajustes/pedidos-b2b",
    "/dashboard/ajustes/dias-sin-entrega",
    "/dashboard/ajustes/codigos-descuento",
  ],
};

function AjustesPage() {
  const { user } = useSession();

  if (!puedeVerAjustes(user.rol)) {
    return <p className="text-sm text-admin-ink-soft">{mensajeSinAcceso(user.rol)}</p>;
  }

  const esB2b = user.tenant.tipoStorefront === "RETAIL_B2B";
  // B2B no usa puntos de envío (Pagos sí aplica: ahí se eligen las modalidades de cobro); Códigos de descuento se oculta si
  // el módulo está apagado.
  const ocultos = new Set<string>();
  if (esB2b) ocultos.add("/dashboard/ajustes/envios");
  if (!moduloActivo(user.tenant.modulosDesactivados, "CODIGOS_DESCUENTO")) ocultos.add("/dashboard/ajustes/codigos-descuento");
  // Menudeo: «Días cerrados» va junto a la información del negocio (su horario). Hotel no la tiene.
  const esB2c = user.tenant.tipoStorefront === "RETAIL_B2C";
  const base = esB2c
    ? GRUPOS.map((g) => (g.titulo === "Negocio" ? { ...g, hrefs: [...g.hrefs, "/dashboard/ajustes/dias-sin-entrega"] } : g))
    : GRUPOS;
  const grupos = (esB2b ? [...base, GRUPO_PEDIDOS_B2B] : base)
    .map((grupo) => ({
      ...grupo,
      hrefs: grupo.hrefs.filter((href) => !ocultos.has(href) && puedeVerSubmodulo(user.rol, href)),
    }))
    .filter((grupo) => grupo.hrefs.length > 0);

  return (
    <div className="flex flex-col gap-7">
      {grupos.map((grupo) => (
        <section key={grupo.titulo} className="flex flex-col gap-3">
          <h2 className="text-xs font-extrabold uppercase tracking-wide text-admin-ink-soft">{grupo.titulo}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {grupo.hrefs.map((href) => {
              const item = ALL_NAV_ITEMS.find((navItem) => navItem.href === href);
              if (!item) return null;
              const Icon = item.icon;
              return (
                <Link key={href} href={href}>
                  <Card className="flex items-center gap-3 transition hover:shadow-md" padding={16}>
                    {/* Monocromático (bg-admin-bg + ink-soft), sin chip de
                        color individual por sección — mismo criterio que el
                        sidebar tras el rediseño a fondo claro (ver
                        nav-items.ts, que ya no trae iconBg/iconColor). */}
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-admin-control)] bg-admin-bg text-admin-ink-soft">
                      <Icon size={22} />
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <span className="text-sm font-bold text-admin-ink">{etiquetaNav(item, user.tenant.tipoStorefront)}</span>
                      <span className="truncate text-xs text-admin-ink-soft">
                        {esB2b && href === "/dashboard/ajustes/pagos"
                          ? DESCRIPCION_PAGOS_B2B
                          : esB2c && href === "/dashboard/ajustes/dias-sin-entrega"
                            ? DESCRIPCION_DIAS_CERRADOS
                            : DESCRIPCIONES[href]}
                      </span>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export default conTipoConocido(AjustesPage);
