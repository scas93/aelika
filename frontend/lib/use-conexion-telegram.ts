"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, conectarTelegram } from "@/lib/api";

// Conexión guiada con el bot de avisos, igual en el paso 7 del alta y en Ajustes → Notificaciones. El enlace es de un solo uso
// y vence; mientras está a la vista se pregunta al servidor para pasar a «Conectado» sin recargar.

export const INTERVALO_REVISION_MS = 3000;

export interface ConexionTelegram {
  url: string | null;
  vencido: boolean;
  generando: boolean;
  falloGenerar: string | null;
  /** Tres revisiones seguidas sin respuesta. */
  falloRevisar: boolean;
  noDisponible: boolean;
  generar: () => void;
  revisar: () => void;
}

export function useConexionTelegram({
  token,
  quiere,
  conectado,
  disponible,
  refrescar,
}: {
  token: string;
  /** La persona pidió conectar (marcó la casilla o tocó «Conectar Telegram»). */
  quiere: boolean;
  conectado: boolean;
  disponible: boolean;
  /** Vuelve a leer el estado real del servidor. */
  refrescar: () => Promise<void>;
}): ConexionTelegram {
  const [enlace, setEnlace] = useState<{ url: string; segundos: number } | null>(null);
  const [vencido, setVencido] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [falloGenerar, setFalloGenerar] = useState<string | null>(null);
  const [fallos, setFallos] = useState(0);
  const [sinBot, setSinBot] = useState(false);
  const enCurso = useRef(false);

  const generar = useCallback(async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    setGenerando(true);
    setFalloGenerar(null);
    setVencido(false);
    setFallos(0);
    try {
      const r = await conectarTelegram(token);
      setEnlace({ url: r.url, segundos: r.venceEnSegundos });
    } catch (err) {
      setEnlace(null);
      if (err instanceof ApiError && err.code === "TELEGRAM_NO_CONFIGURADO") setSinBot(true);
      else setFalloGenerar(err instanceof ApiError && err.status < 500 ? err.message : "Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      enCurso.current = false;
      setGenerando(false);
    }
  }, [token]);

  const noDisponible = !disponible || sinBot;
  const pedirEnlace = quiere && !conectado && !noDisponible && !enlace && !falloGenerar;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pide el enlace al servidor; el estado se fija al responder
    if (pedirEnlace) void generar();
  }, [pedirEnlace, generar]);

  // Una vez conectado el enlace ya se gastó: si después desconectan, se pide otro.
  if (conectado && enlace) setEnlace(null);

  useEffect(() => {
    if (!enlace) return;
    const t = setTimeout(() => setVencido(true), enlace.segundos * 1000);
    return () => clearTimeout(t);
  }, [enlace]);

  const revisar = useCallback(async () => {
    try {
      await refrescar();
      setFallos(0);
    } catch {
      setFallos((n) => n + 1);
    }
  }, [refrescar]);

  const esperando = quiere && !conectado && Boolean(enlace);
  useEffect(() => {
    if (!esperando) return;
    const alVolver = () => {
      if (document.visibilityState === "visible") void revisar();
    };
    const i = setInterval(alVolver, INTERVALO_REVISION_MS);
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    return () => {
      clearInterval(i);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
    };
  }, [esperando, revisar]);

  return {
    url: enlace?.url ?? null,
    vencido,
    generando,
    falloGenerar,
    falloRevisar: fallos >= 3,
    noDisponible,
    generar: () => void generar(),
    revisar: () => void revisar(),
  };
}
