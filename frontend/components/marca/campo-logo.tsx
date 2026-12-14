"use client";

import { useRef } from "react";
import { IconAlertCircle } from "@tabler/icons-react";
import { iniciales } from "@/lib/marca";
import type { useLogo } from "./use-logo";

const BOTON = "inline-flex min-h-10 items-center rounded-full border border-current px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f6bff] disabled:opacity-60";

/** Logo actual (o iniciales) con sus botones. Sin `logo` es de solo lectura. */
export default function CampoLogo({ nombre, logoUrl, logo }: { nombre: string; logoUrl: string | null; logo?: ReturnType<typeof useLogo> }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-4">
      <span className={`flex size-[72px] shrink-0 items-center justify-center overflow-hidden rounded-full text-lg font-bold ${logoUrl ? "" : "border-2 border-dashed border-[#c9c9d6] bg-[#f1f1f6] text-[#4b4b5c]"}`}>
        {logo?.ocupado ? (
          <span aria-hidden="true" className="size-6 animate-spin rounded-full border-2 border-black/20 border-t-black" />
        ) : logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- URL del negocio (R2 o externa)
          <img src={logoUrl} alt="Logo actual" className="size-full object-cover" />
        ) : (
          iniciales(nombre)
        )}
      </span>
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        {logo ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={BOTON} disabled={logo.ocupado !== null} onClick={() => input.current?.click()}>
                {logo.ocupado === "subiendo" ? "Subiendo..." : logoUrl ? "Cambiar logo" : "Subir logo"}
              </button>
              {logoUrl && (
                <button type="button" className="min-h-10 text-sm font-semibold underline disabled:opacity-60" disabled={logo.ocupado !== null} onClick={logo.quitar}>
                  {logo.ocupado === "quitando" ? "Quitando..." : "Quitar"}
                </button>
              )}
              <input
                ref={input}
                type="file"
                accept="image/png,image/jpeg"
                aria-label="Archivo del logo"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ""; // permite volver a elegir el mismo archivo
                  if (file) logo.subir(file);
                }}
              />
            </div>
            <p className="text-[13px] text-[#6b6b7b]">PNG o JPG. Sin logo, usamos tus iniciales.</p>
            {logo.error && (
              <div role="alert" className="flex items-start gap-1.5 text-[13px] font-semibold text-[#b0215e]">
                <IconAlertCircle size={17} className="shrink-0" aria-hidden="true" />
                <span>
                  {logo.error.mensaje}
                  {logo.error.reintentable && (
                    <button type="button" className="ml-2 underline" onClick={logo.reintentar}>
                      Reintentar
                    </button>
                  )}
                </span>
              </div>
            )}
          </>
        ) : (
          <p className="text-[13px] text-[#6b6b7b]">{logoUrl ? "Logo de tu negocio." : "Sin logo, se usan las iniciales."}</p>
        )}
      </div>
    </div>
  );
}
