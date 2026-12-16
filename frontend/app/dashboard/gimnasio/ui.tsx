"use client";

import { useCallback, useEffect, useState } from "react";
import Aviso from "../_components/Aviso";
import ToggleSwitch from "../_components/ToggleSwitch";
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
  if (!roles.includes(user.rol)) return <p className="text-sm text-admin-ink-soft">No tienes permiso para ver esta sección.</p>;
  return <>{children}</>;
}

/** Etiqueta, control, ayuda y error de un campo. El control lleva la clase `admin-input` del panel. */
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
    <label className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-admin-ink">
      <span>
        {etiqueta}
        {opcional && <span className="ml-1.5 font-normal text-admin-ink-soft">Opcional</span>}
      </span>
      {children}
      {error ? (
        <span className="font-normal text-red-600">{error}</span>
      ) : (
        ayuda && <span className="text-xs font-normal text-admin-ink-soft">{ayuda}</span>
      )}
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
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-semibold text-admin-ink">
        {etiqueta}
        {ayuda && <span className="block text-xs font-normal text-admin-ink-soft">{ayuda}</span>}
      </span>
      <ToggleSwitch checked={activo} onChange={() => onCambio(!activo)} label={etiqueta} disabled={deshabilitado} />
    </div>
  );
}

/** Casilla u opción con su explicación debajo. */
export function Opcion({ etiqueta, ayuda, ...input }: { etiqueta: string; ayuda?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex items-start gap-2 text-sm font-semibold text-admin-ink">
      <input className="mt-1" {...input} />
      <span>
        {etiqueta}
        {ayuda && <span className="block text-xs font-normal text-admin-ink-soft">{ayuda}</span>}
      </span>
    </label>
  );
}

/** Aviso informativo con título. */
export function Nota({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <Aviso>
      <span className="block font-bold">{titulo}</span>
      {children}
    </Aviso>
  );
}

export function ErrorBanner({ texto }: { texto: string | null }) {
  return texto ? <Aviso tono="rojo">{texto}</Aviso> : null;
}

export const TEXTO_SUAVE = "text-sm text-admin-ink-soft";
export const ENLACE = "text-sm font-semibold text-admin-accent-dark underline-offset-2 hover:underline";
