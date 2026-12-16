"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { SessionProvider, useSession } from "@/lib/session-context";
import DashboardNav from "./nav";
import AlertaSinAviso from "./_components/AlertaSinAviso";
import { PageHeader } from "./_components/PageHeader";
import { SeccionNoHabilitada, TipoNoHabilitado } from "./_components/TipoNoHabilitado";
import { PREFIJO_PANEL_GIMNASIO, RUTAS_PANEL_GIMNASIO, TIPO_GIMNASIO, esTipoConocido } from "@/lib/tipos-negocio";
import PanelGimnasio from "./gimnasio/panel";

// Teléfono (< 768 px): la barra lateral se oculta y arriba queda una barra fija con ☰ y el nombre del negocio; ☰ abre el menú
// completo encima del contenido.
function BarraMovil({ onAbrirMenu }: { onAbrirMenu: () => void }) {
  const { user } = useSession();
  return (
    <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b border-admin-border bg-white px-4 md:hidden">
      <button
        type="button"
        onClick={onAbrirMenu}
        aria-label="Abrir menú"
        className="-ml-2 flex h-10 w-10 items-center justify-center text-2xl leading-none text-admin-ink-soft transition hover:text-admin-ink"
      >
        ☰
      </button>
      <span className="min-w-0 truncate text-base font-semibold text-admin-ink">{user.tenant.nombre}</span>
    </header>
  );
}

// Un negocio de tipo desconocido (ver lib/tipos-negocio.ts) no ve menú, inicio ni Ajustes: solo el aviso con «Cerrar sesión», en
// cualquier URL del panel. Menudeo, mayoreo y hotel siguen con el panel de siempre.
function PanelDelNegocio({ children }: { children: React.ReactNode }) {
  const { user } = useSession();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  // Gimnasio: fuera de sus rutas no se monta la página (así tampoco llama a la API), solo el aviso.
  const esGimnasio = user.tenant.tipoStorefront === TIPO_GIMNASIO;
  const rutaCerrada = esGimnasio && !RUTAS_PANEL_GIMNASIO.includes(pathname ?? "");

  if (!esGimnasio && !esTipoConocido(user.tenant.tipoStorefront)) {
    return (
      <div className="flex min-h-screen w-full bg-admin-bg font-admin">
        <main className="mx-auto w-full max-w-[920px] flex-1 p-4 md:p-8">
          <TipoNoHabilitado />
        </main>
      </div>
    );
  }

  // El gimnasio tiene su propio armazón y estilo; el resto del panel no cambia.
  if (esGimnasio) return <PanelGimnasio>{rutaCerrada ? <SeccionNoHabilitada /> : children}</PanelGimnasio>;
  // Las pantallas del gimnasio no existen para los demás tipos.
  const ajena = (pathname ?? "").startsWith(PREFIJO_PANEL_GIMNASIO);

  return (
        <div className="flex min-h-screen w-full bg-admin-bg font-admin">
          <DashboardNav open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
          {/* min-w-0: sin él, el contenido más ancho (p. ej. una tabla) agranda esta columna más allá de la pantalla y la página gana scroll horizontal. */}
          <div className="flex min-w-0 flex-1 flex-col">
            <BarraMovil onAbrirMenu={() => setSidebarOpen(true)} />
            <main className="mx-auto w-full max-w-[920px] flex-1 p-4 max-md:pt-[4.5rem] md:p-8">
              {ajena ? (
                <SeccionNoHabilitada />
              ) : (
                <>
                  <PageHeader />
                  <AlertaSinAviso />
                  {children}
                </>
              )}
            </main>
          </div>
        </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <PanelDelNegocio>{children}</PanelDelNegocio>
    </SessionProvider>
  );
}
