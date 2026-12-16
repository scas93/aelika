"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Figtree } from "next/font/google";
import { IconDots } from "@tabler/icons-react";
import { useSession } from "@/lib/session-context";
import { NAV_GIMNASIO, navGimnasio } from "../nav-items";
import { ROL_GIMNASIO, iniciales } from "./modelo";
import "./gimnasio.css";

const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree" });

const TITULOS: Record<string, string> = {
  "/dashboard/gimnasio/disciplinas": "Disciplinas",
  "/dashboard/gimnasio/mas": "Más",
  "/dashboard/cambiar-password": "Contraseña",
};

function Cuenta({ movil }: { movil?: boolean }) {
  const { user, logout } = useSession();
  const [abierto, setAbierto] = useState(false);
  return (
    <div className={`gym-cuenta ${movil ? "gym-cuenta--movil" : ""}`}>
      <button type="button" aria-haspopup="menu" aria-expanded={abierto} aria-label="Tu cuenta" onClick={() => setAbierto((v) => !v)}>
        <span className="gym-avatar">{iniciales(user.nombre)}</span>
        {!movil && (
          <span>
            <b>{user.nombre}</b>
            <small>{ROL_GIMNASIO[user.rol]}</small>
          </span>
        )}
      </button>
      {abierto && (
        <div className="gym-menu" role="menu">
          <Link href="/dashboard/cambiar-password" role="menuitem" onClick={() => setAbierto(false)}>
            Cambiar contraseña
          </Link>
          <button type="button" role="menuitem" onClick={logout}>
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}

/** Armazón del panel de un gimnasio: barra lateral en computadora; barra superior y pestañas en teléfono. */
export default function PanelGimnasio({ children }: { children: React.ReactNode }) {
  const { user } = useSession();
  const pathname = usePathname() ?? "/dashboard";
  const items = navGimnasio(user.rol);
  const titulo = TITULOS[pathname] ?? NAV_GIMNASIO.find((i) => i.href === pathname)?.label ?? "Aelika";
  const actual = (href: string) => (pathname === href ? ("page" as const) : undefined);
  const clases = items.find((i) => i.label === "Clases");

  return (
    <div className={`gym ${figtree.variable}`}>
      <nav className="gym-nav" aria-label="Menú">
        <span className="gym-nav__brand">{user.tenant.nombre}</span>
        {items.map((item, i) => (
          <div key={item.href}>
            {item.grupo && items[i - 1]?.grupo !== item.grupo && <p className="gym-nav__grupo">{item.grupo}</p>}
            <Link href={item.href} aria-current={actual(item.href)}>
              <item.icon size={20} />
              {item.label}
            </Link>
          </div>
        ))}
        <Cuenta />
      </nav>

      <div className="gym-main">
        <header className="gym-topbar">
          <h1>{titulo}</h1>
          <Cuenta movil />
        </header>
        <main className="gym-content">{children}</main>
      </div>

      {/* El Operador solo tiene «Hoy»: sin barra inferior. */}
      {clases && (
        <nav className="gym-tabbar" aria-label="Secciones">
          {[items[0], clases].map((item) => (
            <Link key={item.href} href={item.href} aria-current={actual(item.href)}>
              <item.icon size={22} />
              {item.label}
            </Link>
          ))}
          <Link href="/dashboard/gimnasio/mas" aria-current={actual("/dashboard/gimnasio/mas")}>
            <IconDots size={22} />
            Más
          </Link>
        </nav>
      )}
    </div>
  );
}
