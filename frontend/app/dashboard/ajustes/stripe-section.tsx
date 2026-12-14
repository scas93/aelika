"use client";

import { useState } from "react";
import { ApiError, updateTenantSettings } from "@/lib/api";
import { estadoStripe, useConexionStripe, type CuentaStripe, type EstadoStripe } from "@/lib/use-conexion-stripe";
import Card from "../_components/Card";
import Button from "../_components/Button";
import Badge from "../_components/Badge";
import ToggleSwitch from "../_components/ToggleSwitch";

// Basic shape check only ("algo@algo.algo") — the backend (@IsEmail, class-validator)
// is the real source of truth, this is just to catch obvious typos before a
// round trip to the server.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const BADGE: Record<EstadoStripe, { texto: string; variante: "neutro" | "advertencia" | "exito" }> = {
  sin_conectar: { texto: "Sin conectar", variante: "neutro" },
  pendiente: { texto: "Pendiente", variante: "advertencia" },
  conectado: { texto: "Conectado", variante: "exito" },
};

export default function StripeSection({
  token,
  stripeContactEmail,
  onStripeContactEmailUpdated,
  cuenta,
  onCuenta,
  aceptaTarjeta,
  aceptaEfectivo,
  onAceptaTarjeta,
}: {
  token: string;
  stripeContactEmail: string | null;
  onStripeContactEmailUpdated: (correo: string | null) => void;
  cuenta: CuentaStripe;
  onCuenta: (cuenta: CuentaStripe) => void;
  aceptaTarjeta: boolean;
  aceptaEfectivo: boolean;
  onAceptaTarjeta: (valor: boolean) => void;
}) {
  const [correo, setCorreo] = useState(stripeContactEmail ?? "");
  const [savingCorreo, setSavingCorreo] = useState(false);
  const [correoSaved, setCorreoSaved] = useState(false);
  const [correoError, setCorreoError] = useState<string | null>(null);
  const [guardandoTarjeta, setGuardandoTarjeta] = useState(false);
  const [errorTarjeta, setErrorTarjeta] = useState<string | null>(null);

  const stripe = useConexionStripe(token, "ajustes", cuenta, onCuenta);
  const actual = stripe.cuenta ?? cuenta;
  const estado = estadoStripe(actual);
  const sinDepositos = estado === "conectado" && !actual.payoutsEnabled;
  // La tarjeta es el único método: no se puede apagar.
  const tarjetaUnica = aceptaTarjeta && !aceptaEfectivo;

  async function alternarTarjeta() {
    setGuardandoTarjeta(true);
    setErrorTarjeta(null);
    try {
      const settings = await updateTenantSettings(token, { aceptaTarjeta: !aceptaTarjeta });
      onAceptaTarjeta(settings.aceptaTarjeta ?? !aceptaTarjeta);
    } catch (err) {
      setErrorTarjeta(err instanceof ApiError ? err.message : "No se pudo guardar el cambio");
    } finally {
      setGuardandoTarjeta(false);
    }
  }

  async function handleGuardarCorreo(e: React.FormEvent) {
    e.preventDefault();
    setCorreoError(null);
    setCorreoSaved(false);

    const correoTrimmed = correo.trim();
    if (correoTrimmed !== "" && !EMAIL_PATTERN.test(correoTrimmed)) {
      setCorreoError("El correo no tiene un formato válido");
      return;
    }

    setSavingCorreo(true);
    try {
      const settings = await updateTenantSettings(token, { stripeContactEmail: correoTrimmed || undefined });
      onStripeContactEmailUpdated(settings.stripeContactEmail);
      setCorreoSaved(true);
    } catch (err) {
      setCorreoError(err instanceof ApiError ? err.message : "No se pudo guardar el correo");
    } finally {
      setSavingCorreo(false);
    }
  }

  // Conectar por primera vez y continuar una verificación son la misma petición; al volver, la tarjeta queda encendida.
  function conectar() {
    onAceptaTarjeta(true);
    void stripe.conectar();
  }

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-extrabold text-admin-ink">Cobros con tarjeta (Stripe)</h2>
        <p className="text-sm text-admin-ink-soft">
          Conecta tu cuenta de Stripe para poder recibir pagos con tarjeta en tu catálogo web.
        </p>
      </div>

      <form onSubmit={handleGuardarCorreo} className="flex flex-col gap-1.5">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Correo de contacto para Stripe
          <input
            type="email"
            value={correo}
            onChange={(e) => {
              setCorreo(e.target.value);
              setCorreoSaved(false);
            }}
            placeholder="contacto@tunegocio.com"
            className="admin-input"
          />
          <span className="text-xs font-normal text-admin-ink-soft">
            El correo donde Stripe manda avisos de verificación y pagos de este negocio — no necesariamente el
            correo público del negocio.
          </span>
        </label>

        {correoError && <p className="text-sm text-red-600">{correoError}</p>}
        {correoSaved && !correoError && <p className="text-sm text-admin-green-dark">Guardado.</p>}

        <Button type="submit" variant="secondary" size="barra" disabled={savingCorreo} className="mt-1 self-start">
          {savingCorreo ? "Guardando..." : "Guardar correo"}
        </Button>
      </form>

      <div className="self-start">
        <Badge variant={BADGE[estado].variante}>{stripe.consultando ? "Consultando" : BADGE[estado].texto}</Badge>
      </div>

      {estado === "pendiente" && (
        <p className="text-sm font-medium text-admin-ink-soft">
          Stripe todavía necesita datos tuyos o los está revisando. Tu tienda mostrará la tarjeta cuando habilite los cobros.
        </p>
      )}
      {sinDepositos && (
        <p className="text-sm font-medium text-admin-ink-soft">
          Ya puedes cobrar, pero Stripe aún no habilita los depósitos a tu banco. Completa tus datos para recibir tu dinero.
        </p>
      )}

      {estado === "conectado" && (
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm font-semibold text-admin-ink">
            {aceptaTarjeta ? "Tu tienda ofrece pago con tarjeta." : "La tarjeta está apagada: tu tienda no la ofrece."}
          </p>
          <ToggleSwitch checked={aceptaTarjeta} onChange={() => void alternarTarjeta()} label="Aceptar pago con tarjeta" disabled={guardandoTarjeta || tarjetaUnica} />
        </div>
      )}
      {estado === "conectado" && tarjetaUnica && (
        <p className="text-sm text-admin-ink-soft">Para apagar la tarjeta primero enciende el pago al recoger o al recibir.</p>
      )}
      {errorTarjeta && <p className="text-sm text-red-600">{errorTarjeta}</p>}

      {!stripeContactEmail && (
        <p className="text-sm text-admin-ink-soft">Guarda tu correo de contacto para poder conectar con Stripe.</p>
      )}

      {stripe.noDisponible && <p className="text-sm text-admin-ink-soft">El pago en línea no está disponible por ahora.</p>}
      {stripe.regreso === "expirado" && estado !== "conectado" && !stripe.fallo && (
        <p role="alert" className="text-sm text-red-600">El enlace de Stripe venció. No perdiste nada: vuelve a intentarlo.</p>
      )}
      {stripe.fallo && (
        <p role="alert" className="text-sm text-red-600">
          {stripe.fallo.donde === "abrir" ? "No pudimos abrir Stripe. " : "No pudimos confirmar tu conexión con Stripe. "}
          {stripe.fallo.mensaje}
        </p>
      )}

      {(estado !== "conectado" || sinDepositos) && !stripe.noDisponible && (
        <Button type="button" onClick={conectar} disabled={stripe.abriendo || !stripeContactEmail} className="self-start">
          {stripe.abriendo ? "Abriendo Stripe..." : estado === "sin_conectar" ? "Conectar con Stripe" : "Continuar en Stripe"}
        </Button>
      )}

      {estado !== "sin_conectar" && (
        <Button type="button" variant="secondary" onClick={() => void stripe.consultar()} disabled={stripe.consultando} className="self-start">
          {stripe.consultando ? "Consultando..." : "Actualizar estado"}
        </Button>
      )}
    </Card>
  );
}
