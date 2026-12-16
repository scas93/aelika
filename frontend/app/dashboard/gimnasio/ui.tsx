"use client";

import { useCallback, useEffect, useState } from "react";
import { IconX } from "@tabler/icons-react";
import { ApiError, type Role } from "@/lib/api";
import { useSession } from "@/lib/session-context";

export const mensajeDe = (err: unknown, porDefecto: string) => (err instanceof ApiError ? err.message : porDefecto);

/** Carga con error y recarga. `pedir` debe ser estable (useCallback). */
export function useCarga<T>(pedir: () => Promise<T>) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(
    () =>
      pedir()
        .then((d) => {
          setDatos(d);
          setError(null);
        })
        .catch((err) => setError(mensajeDe(err, "No se pudo cargar la información"))),
    [pedir],
  );
  useEffect(() => {
    void cargar();
  }, [cargar]);
  return { datos, error, cargar };
}

/** La pantalla solo se monta (y pide datos) para los roles indicados; la API aplica la misma regla. */
export function SoloRoles({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { user } = useSession();
  if (!roles.includes(user.rol)) return <p className="gym-sub">No tienes permiso para ver esta sección.</p>;
  return <>{children}</>;
}

export function Dialogo({ titulo, onClose, children, pie }: { titulo: string; onClose: () => void; children: React.ReactNode; pie: React.ReactNode }) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onClose]);
  return (
    <div className="gym-scrim">
      <div className="gym-dialog" role="dialog" aria-modal="true" aria-label={titulo}>
        <h2>{titulo}</h2>
        <button type="button" className="gym-icono gym-dialog__x" aria-label="Cerrar" onClick={onClose}>
          <IconX size={18} />
        </button>
        {children}
        <div className="gym-dialog__foot">{pie}</div>
      </div>
    </div>
  );
}

export function Campo({
  etiqueta,
  opcional,
  ayuda,
  error,
  children,
}: {
  etiqueta: string;
  opcional?: boolean;
  ayuda?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="gym-field" data-error={error ? "" : undefined}>
      <span>
        {etiqueta}
        {opcional && <small>Opcional</small>}
      </span>
      {children}
      {error ? <span className="gym-err">{error}</span> : ayuda && <span className="gym-hint">{ayuda}</span>}
    </label>
  );
}

export function Interruptor({
  etiqueta,
  ayuda,
  activo,
  onCambio,
  deshabilitado,
}: {
  etiqueta: string;
  ayuda?: string;
  activo: boolean;
  onCambio: (v: boolean) => void;
  deshabilitado?: boolean;
}) {
  return (
    <label className="gym-switch">
      <span>
        {etiqueta}
        {ayuda && <small>{ayuda}</small>}
      </span>
      <input type="checkbox" role="switch" checked={activo} disabled={deshabilitado} onChange={(e) => onCambio(e.target.checked)} />
    </label>
  );
}

export function Pill({ color = "neutral", children }: { color?: string; children: React.ReactNode }) {
  return <span className={`gym-pill gym-pill--${color}`}>{children}</span>;
}

export function ErrorBanner({ texto }: { texto: string | null }) {
  return texto ? (
    <p className="gym-banner gym-banner--error" role="alert">
      {texto}
    </p>
  ) : null;
}
