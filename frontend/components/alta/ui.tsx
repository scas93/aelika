"use client";

import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { IconAlertCircle } from "@tabler/icons-react";

export const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-alta-focus";

export function BotonAlta({ variante = "principal", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: "principal" | "secundario" }) {
  const color = variante === "principal" ? "border-alta-ink bg-alta-ink text-white" : "border-alta-ink bg-white text-alta-ink";
  return (
    <button
      className={`inline-flex min-h-[52px] flex-1 items-center justify-center rounded-full border px-3 text-[17px] font-semibold disabled:cursor-wait disabled:opacity-60 md:flex-none md:px-7 ${color} ${FOCO} ${className}`}
      {...props}
    />
  );
}

export function MensajeError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="flex items-start gap-1.5 text-[13px] font-semibold text-alta-pink-text">
      <IconAlertCircle size={17} className="shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

export const ETIQUETA = "text-sm font-bold text-alta-ink";
export const borde = (tono: "neutral" | "ok" | "error") => (tono === "ok" ? "border-alta-success" : tono === "error" ? "border-alta-pink-text" : "border-alta-line-strong");

/** Campo de texto con etiqueta y, debajo, la ayuda o el error. */
export function Campo({ etiqueta, ayuda, error, ...input }: InputHTMLAttributes<HTMLInputElement> & { etiqueta: string; ayuda?: string; error?: string | null }) {
  const id = useId();
  const nota = `${id}-nota`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={ETIQUETA}>
        {etiqueta}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? nota : undefined}
        className={`h-[52px] w-full rounded-xl border bg-white px-4 text-[17px] font-medium text-alta-ink placeholder:text-alta-ink-subtle ${borde(error ? "error" : "neutral")} ${FOCO}`}
        {...input}
      />
      {error ? (
        <MensajeError id={nota}>{error}</MensajeError>
      ) : (
        ayuda && (
          <p id={nota} className="text-[13px] text-alta-ink-muted">
            {ayuda}
          </p>
        )
      )}
    </div>
  );
}
