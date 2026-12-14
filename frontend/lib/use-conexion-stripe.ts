"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, createTenantStripeAccount, fetchTenantStripeStatus } from "@/lib/api";

// Conexión con Stripe, igual en el paso 6 del alta y en Ajustes → Pagos. «Conectado» = cobros habilitados, el mismo
// criterio con el que la tienda ofrece la tarjeta (los depósitos no cuentan).

export interface CuentaStripe {
  cuenta: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

export type EstadoStripe = "sin_conectar" | "pendiente" | "conectado";

export const estadoStripe = (c: CuentaStripe): EstadoStripe => (!c.cuenta ? "sin_conectar" : c.chargesEnabled ? "conectado" : "pendiente");

/** Con qué se regresó de Stripe (?stripe=…); se borra de la URL para que recargar no lo repita. */
function leerRegreso(): "volvio" | "expirado" | null {
  if (typeof window === "undefined") return null;
  const valor = new URLSearchParams(window.location.search).get("stripe");
  return valor === "volvio" || valor === "expirado" ? valor : null;
}

export interface Fallo {
  donde: "abrir" | "consultar";
  mensaje: string;
}

export function useConexionStripe(token: string, destino: "alta" | "ajustes", inicial: CuentaStripe | null, onCambio?: (c: CuentaStripe) => void) {
  const [cuenta, setCuenta] = useState<CuentaStripe | null>(inicial);
  const [regreso] = useState(leerRegreso);
  const [abriendo, setAbriendo] = useState(false);
  const [consultando, setConsultando] = useState(false);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [noDisponible, setNoDisponible] = useState(false);

  if (inicial && !cuenta) setCuenta(inicial);

  const registrarFallo = useCallback((err: unknown, donde: Fallo["donde"]) => {
    if (err instanceof ApiError && err.code === "STRIPE_NO_CONFIGURADO") return setNoDisponible(true);
    setFallo({ donde, mensaje: err instanceof ApiError ? err.message : "Revisa tu conexión a internet." });
  }, []);

  /** Estado real, preguntado a Stripe. */
  const consultar = useCallback(async () => {
    setConsultando(true);
    setFallo(null);
    try {
      const s = await fetchTenantStripeStatus(token);
      if (s.configurado === false) setNoDisponible(true);
      const nueva = { cuenta: s.estado === "con_cuenta", chargesEnabled: Boolean(s.chargesEnabled), payoutsEnabled: Boolean(s.payoutsEnabled) };
      setCuenta(nueva);
      onCambio?.(nueva);
    } catch (err) {
      registrarFallo(err, "consultar");
    } finally {
      setConsultando(false);
    }
  }, [token, onCambio, registrarFallo]);

  async function conectar() {
    setAbriendo(true);
    setFallo(null);
    try {
      const { url } = await createTenantStripeAccount(token, destino);
      // En la misma pestaña, para que Stripe regrese a esta pantalla.
      window.location.assign(url);
    } catch (err) {
      setAbriendo(false);
      registrarFallo(err, "abrir");
    }
  }

  // Al volver de Stripe, o si quedó a medias (pestaña cerrada), se pregunta el estado real. A una cuenta ya completa no.
  const porConfirmar = Boolean(cuenta) && (regreso !== null || (cuenta!.cuenta && !(cuenta!.chargesEnabled && cuenta!.payoutsEnabled)));
  const [confirmado, setConfirmado] = useState(false);
  useEffect(() => {
    if (!porConfirmar || confirmado) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consulta inicial al servidor
    setConfirmado(true);
    void consultar();
  }, [porConfirmar, confirmado, consultar]);

  useEffect(() => {
    if (regreso) window.history.replaceState(null, "", window.location.pathname);
  }, [regreso]);

  // «Atrás» del navegador desde Stripe restaura la página tal cual: hay que soltar el botón y volver a preguntar.
  useEffect(() => {
    function alVolver(e: PageTransitionEvent) {
      if (!e.persisted) return;
      setAbriendo(false);
      void consultar();
    }
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  }, [consultar]);

  return { cuenta, regreso, abriendo, consultando, fallo, noDisponible, conectar, consultar };
}
