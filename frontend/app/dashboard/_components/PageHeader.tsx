"use client";

import { usePathname } from "next/navigation";
import { useSession } from "@/lib/session-context";
import { ALL_NAV_ITEMS, TITULOS_GIMNASIO, buscarPorHref, etiquetaNav } from "../nav-items";
import { TIPO_GIMNASIO } from "@/lib/tipos-negocio";

// Encabezado de página DENTRO del área de contenido: solo el título. Todos los controles de la página (selector de periodo,
// buscador, Filtros, exportar, crear…) van en UNA fila debajo, la barra de controles (BarraBusqueda).
export function PageHeader() {
  const pathname = usePathname();
  const { user } = useSession();
  const items = user.tenant.tipoStorefront === TIPO_GIMNASIO ? [...TITULOS_GIMNASIO, ...ALL_NAV_ITEMS] : ALL_NAV_ITEMS;
  const current = buscarPorHref(items, pathname ?? "");
  // El detalle de un socio (/socios/<id>) no está en el menú: su título es fijo.
  const detalleDeSocio = user.tenant.tipoStorefront === TIPO_GIMNASIO && /^\/dashboard\/gimnasio\/socios\/[^/]+$/.test(pathname ?? "");
  const listaDeClase = user.tenant.tipoStorefront === TIPO_GIMNASIO && /^\/dashboard\/gimnasio\/lista\/[^/]+$/.test(pathname ?? "");
  const title = detalleDeSocio ? "Socio" : listaDeClase ? "Pase de lista" : current ? etiquetaNav(current, user.tenant.tipoStorefront) : "Aelika";

  return (
    <div className="mb-3 flex items-center">
      <h1 className="min-w-0 truncate text-xl font-bold text-admin-ink">{title}</h1>
    </div>
  );
}
