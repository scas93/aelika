"use client";

import { useEffect, useState } from "react";
import { fetchSolicitudesResumen } from "@/lib/api";

/** Cuántas solicitudes de paquete esperan pago. Lo usan el menú y «Hoy»; quien resuelve una avisa para que se relea. */
const EVENTO = "gimnasio:pendientes";

export const avisarPendientes = () => window.dispatchEvent(new Event(EVENTO));

/** `clave` (p. ej. la ruta) obliga a releer al cambiar. `activo` false = no pide nada. */
export function usePendientes(token: string, activo: boolean, clave = "") {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    const leer = () => {
      // Si falla, el número simplemente no cambia: no es motivo para romper el menú.
      Promise.resolve(fetchSolicitudesResumen(token))
        .then((r) => vivo && r && setN(r.pendientes))
        .catch(() => undefined);
    };
    leer();
    window.addEventListener(EVENTO, leer);
    window.addEventListener("focus", leer);
    return () => {
      vivo = false;
      window.removeEventListener(EVENTO, leer);
      window.removeEventListener("focus", leer);
    };
  }, [token, activo, clave]);
  return n;
}
