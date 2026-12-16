import Link from "next/link";
import type { Icon } from "@tabler/icons-react";
import Card from "./Card";

export interface GrupoAjustes {
  titulo: string;
  tarjetas: { href: string; label: string; descripcion: string; icon: Icon }[];
}

/** El índice de Ajustes: grupos con una tarjeta por submódulo. Cada tipo de negocio decide qué grupos y quién ve cada uno. */
export default function GruposAjustes({ grupos }: { grupos: GrupoAjustes[] }) {
  return (
    <div className="flex flex-col gap-7">
      {grupos.map((grupo) => (
        <section key={grupo.titulo} className="flex flex-col gap-3">
          <h2 className="text-xs font-extrabold uppercase tracking-wide text-admin-ink-soft">{grupo.titulo}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {grupo.tarjetas.map(({ href, label, descripcion, icon: Icono }) => (
              <Link key={href} href={href}>
                <Card className="flex items-center gap-3 transition hover:shadow-md" padding={16}>
                  {/* Monocromático (bg-admin-bg + ink-soft), sin chip de color por sección: mismo criterio que el sidebar. */}
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-admin-control)] bg-admin-bg text-admin-ink-soft">
                    <Icono size={22} />
                  </span>
                  <div className="flex min-w-0 flex-col">
                    <span className="text-sm font-bold text-admin-ink">{label}</span>
                    <span className="truncate text-xs text-admin-ink-soft">{descripcion}</span>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
