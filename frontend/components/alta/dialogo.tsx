"use client";

import { useEffect, useRef } from "react";
import { BotonAlta, FOCO } from "./ui";

export const PREGUNTA_PUBLICAR = "¿Publicar tu tienda?";
export const TEXTO_PUBLICAR = "Tus clientes podrán verla y hacer pedidos desde hoy. Puedes marcar días cerrados cuando quieras.";

/** Confirmación de publicar (tablero 9b). */
export default function DialogoPublicar({ enviando, onPublicar, onCerrar }: { enviando: boolean; onPublicar: () => void; onCerrar: () => void }) {
  const primero = useRef<HTMLDivElement>(null);
  useEffect(() => {
    primero.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && !enviando && onCerrar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [enviando, onCerrar]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 md:items-center">
      <div ref={primero} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="dlg-publicar" className="relative flex w-full max-w-[440px] flex-col gap-3 rounded-[20px] bg-white p-6 font-alta text-alta-ink outline-none">
        <button type="button" aria-label="Cerrar" onClick={onCerrar} disabled={enviando} className={`absolute right-3 top-3 flex size-10 items-center justify-center rounded-full text-xl ${FOCO}`}>
          ✕
        </button>
        <h3 id="dlg-publicar" className="pr-10 text-xl font-bold">
          {PREGUNTA_PUBLICAR}
        </h3>
        <p className="text-[15px] leading-normal text-alta-ink-body">{TEXTO_PUBLICAR}</p>
        <div className="mt-2 flex gap-3 md:justify-end">
          <BotonAlta type="button" variante="secundario" onClick={onCerrar} disabled={enviando}>
            Todavía no
          </BotonAlta>
          <BotonAlta type="button" onClick={onPublicar} disabled={enviando}>
            {enviando ? "Un momento..." : "Publicar"}
          </BotonAlta>
        </div>
      </div>
    </div>
  );
}
