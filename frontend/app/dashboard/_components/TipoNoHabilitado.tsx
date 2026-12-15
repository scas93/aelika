"use client";

import type { ComponentType } from "react";
import { useSession } from "@/lib/session-context";
import { esTipoConocido } from "@/lib/tipos-negocio";
import Card from "./Card";

/**
 * Pantalla de un negocio cuyo tipo este panel no conoce (ver lib/tipos-negocio.ts). Es lo único que ve: sin menú, inicio ni
 * Ajustes de menudeo, mayoreo u hotel. Solo ofrece cerrar sesión.
 */
export function TipoNoHabilitado() {
  const { user, logout } = useSession();
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Card className="flex max-w-[460px] flex-col gap-3 text-center" padding={24}>
        <h1 className="text-lg font-bold text-admin-ink">{user.tenant.nombre}</h1>
        <p className="text-sm font-semibold text-admin-ink">Tu tipo de negocio todavía no está habilitado en el panel.</p>
        <p className="text-sm text-admin-ink-soft">
          Tu cuenta existe y puedes iniciar sesión, pero este panel aún no tiene pantallas para tu tipo de negocio. Escríbenos y te avisamos
          cuando esté listo.
        </p>
        <button
          type="button"
          onClick={logout}
          className="mx-auto mt-1 h-10 rounded-[var(--radius-admin-control)] border border-admin-border px-4 text-sm font-semibold text-admin-ink transition hover:bg-admin-bg"
        >
          Cerrar sesión
        </button>
      </Card>
    </div>
  );
}

/**
 * Envuelve una página del panel que decide qué mostrar según el tipo de negocio: con un tipo desconocido muestra el aviso en vez
 * de la pantalla. Con menudeo, mayoreo u hotel devuelve la página tal cual (mismos hooks, mismo resultado).
 */
export function conTipoConocido<P extends object>(Pagina: ComponentType<P>): ComponentType<P> {
  function ConTipoConocido(props: P) {
    const { user } = useSession();
    if (!esTipoConocido(user.tenant.tipoStorefront)) return <TipoNoHabilitado />;
    return <Pagina {...props} />;
  }
  ConTipoConocido.displayName = `conTipoConocido(${Pagina.displayName ?? Pagina.name ?? "Pagina"})`;
  return ConTipoConocido;
}
