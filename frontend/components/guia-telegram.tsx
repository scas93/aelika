"use client";

import { useEffect, useId, useState } from "react";
import { IconCircleCheck } from "@tabler/icons-react";
import type { ConexionTelegram } from "@/lib/use-conexion-telegram";

// Las dos formas de conectar Telegram (en este equipo o en otro). La comparten el alta y el panel; cambia solo el estilo.
const ESTILO = {
  alta: {
    seccion: "flex flex-col items-start gap-2 border-t border-alta-line pt-4",
    titulo: "text-sm font-bold",
    nota: "text-[13px] leading-normal text-alta-ink-muted",
    boton:
      "inline-flex min-h-10 items-center rounded-full border border-alta-ink bg-white px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-alta-focus",
    campo: "h-[52px] w-full rounded-xl border border-alta-line-strong bg-white px-4 text-[15px] font-medium",
    error: "flex flex-col items-start gap-2 rounded-[20px] bg-alta-pink-tint p-4 text-sm",
    enlace: "min-h-10 text-sm font-bold underline",
  },
  panel: {
    seccion: "flex flex-col items-start gap-2 border-t border-admin-border pt-4",
    titulo: "text-sm font-bold text-admin-ink",
    nota: "text-xs text-admin-ink-soft",
    boton:
      "inline-flex min-h-10 items-center rounded-[var(--radius-admin-control)] border border-admin-border bg-white px-4 text-sm font-semibold text-admin-ink",
    campo: "admin-input w-full",
    error: "flex flex-col items-start gap-2 text-sm text-red-600",
    enlace: "min-h-10 text-sm font-semibold text-admin-ink underline",
  },
} as const;

export default function GuiaTelegram({ tono, conexion }: { tono: keyof typeof ESTILO; conexion: ConexionTelegram }) {
  const e = ESTILO[tono];
  const id = useId();
  const [copiado, setCopiado] = useState<"si" | "no" | null>(null);

  useEffect(() => {
    if (copiado !== "si") return;
    const t = setTimeout(() => setCopiado(null), 3000);
    return () => clearTimeout(t);
  }, [copiado]);

  async function copiar(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado("si");
    } catch {
      setCopiado("no");
    }
  }

  if (conexion.falloGenerar || conexion.vencido) {
    return (
      <div role="alert" className={e.error}>
        <p className="font-bold">{conexion.vencido ? "El enlace de Telegram venció" : "No pudimos crear el enlace de Telegram"}</p>
        <p>{conexion.vencido ? "No perdiste nada. Genera otro y toca Iniciar." : conexion.falloGenerar}</p>
        <button type="button" onClick={conexion.generar} disabled={conexion.generando} className={e.boton}>
          {conexion.vencido ? "Generar otro enlace" : "Reintentar"}
        </button>
      </div>
    );
  }
  if (!conexion.url) {
    return (
      <p role="status" className={e.nota}>
        Preparando tu enlace de Telegram...
      </p>
    );
  }
  const url = conexion.url;
  return (
    <>
      <div className={e.seccion}>
        <p className={e.titulo}>En este equipo</p>
        <p className={e.nota}>Si tienes Telegram en este equipo, conéctalo aquí. Al abrirlo, toca Iniciar.</p>
        <a href={url} target="_blank" rel="noopener noreferrer" className={e.boton}>
          Abrir Telegram
        </a>
      </div>
      <div className={e.seccion}>
        <p className={e.titulo}>En otro equipo</p>
        <p className={e.nota}>Copia el enlace y ábrelo en el equipo donde tienes Telegram.</p>
        <label htmlFor={id} className={e.titulo}>
          Enlace de conexión
        </label>
        <input id={id} readOnly value={url} onFocus={(ev) => ev.target.select()} className={e.campo} />
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" onClick={() => void copiar(url)} className={e.boton}>
            Copiar enlace
          </button>
          <button type="button" onClick={conexion.generar} disabled={conexion.generando} className={e.enlace}>
            Generar otro enlace
          </button>
        </div>
        {copiado === "no" && <p className={e.nota}>No pudimos copiarlo. Selecciona el enlace y cópialo a mano.</p>}
      </div>
      {conexion.falloRevisar && (
        <div role="alert" className={e.error}>
          <p className="font-bold">No pudimos revisar la conexión</p>
          <p>Revisa tu internet. Lo que elegiste sigue aquí.</p>
          <button type="button" onClick={conexion.revisar} className={e.boton}>
            Revisar otra vez
          </button>
        </div>
      )}
      {copiado === "si" && (
        <div role="status" className="fixed inset-x-4 bottom-4 z-50 flex justify-center md:inset-x-auto md:bottom-6 md:left-6">
          <span className="flex items-center gap-2 rounded-full bg-neutral-900 px-4 py-3 text-sm font-bold text-white shadow-lg">
            <IconCircleCheck size={20} aria-hidden="true" />
            Enlace copiado
          </span>
        </div>
      )}
    </>
  );
}
