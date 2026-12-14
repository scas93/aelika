"use client";

import { useState } from "react";
import Link from "next/link";
import { ApiError, register } from "@/lib/api";
import type { RegistroPorVerificar } from "@/lib/session";
import MarcoAlta from "./marco";
import { Campo, FOCO } from "./ui";
import { errorDeAlta, type ErrorAlta } from "./errores";

export interface DatosCuenta {
  nombreDueno: string;
  email: string;
  password: string;
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CORREO_INCOMPLETO = "Escribe tu correo completo, por ejemplo nombre@correo.com.";

function revisar({ nombreDueno, email, password }: DatosCuenta): Partial<DatosCuenta> {
  const errores: Partial<DatosCuenta> = {};
  if (nombreDueno.trim().length < 2) errores.nombreDueno = "Escribe tu nombre.";
  if (!CORREO.test(email.trim())) errores.email = CORREO_INCOMPLETO;
  const faltan = 8 - password.length;
  if (faltan > 0) errores.password = `Usa al menos 8 caracteres. ${faltan === 1 ? "Te falta 1." : `Te faltan ${faltan}.`}`;
  else if (password.length > 72) errores.password = "Usa como máximo 72 caracteres.";
  return errores;
}

/** Paso 1. `enviado` = lo último que ya pidió código: si no cambió nada, continuar no pide otro. */
export default function PasoCuenta({
  datos,
  onCambio,
  enviado,
  onRegistrado,
}: {
  datos: DatosCuenta;
  onCambio: (d: DatosCuenta) => void;
  enviado: (RegistroPorVerificar & { huella: string }) | null;
  onRegistrado: (r: RegistroPorVerificar & { huella: string }) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [intentado, setIntentado] = useState(false);
  const [correoRechazado, setCorreoRechazado] = useState<{ email: string; mensaje: string } | null>(null);
  const [verContrasena, setVerContrasena] = useState(false);
  const campo = (k: keyof DatosCuenta) => (e: React.ChangeEvent<HTMLInputElement>) => onCambio({ ...datos, [k]: e.target.value });

  const errores: Partial<DatosCuenta> = intentado ? revisar(datos) : {};
  if (correoRechazado?.email === datos.email) errores.email = correoRechazado.mensaje;

  async function continuar() {
    setIntentado(true);
    setError(null);
    if (Object.keys(revisar(datos)).length) return;
    const huella = JSON.stringify([datos.nombreDueno, datos.email.trim().toLowerCase(), datos.password]);
    if (enviado?.huella === huella) return onRegistrado(enviado);
    setEnviando(true);
    setCorreoRechazado(null);
    try {
      const { registroId, email } = await register(datos);
      onRegistrado({ registroId, email, huella });
    } catch (err) {
      // Lo que el servidor rechaza del correo se marca en su campo.
      if (err instanceof ApiError && err.code === "CORREO_DESECHABLE") setCorreoRechazado({ email: datos.email, mensaje: err.message });
      else if (err instanceof ApiError && err.status === 400 && err.message.includes("email")) setCorreoRechazado({ email: datos.email, mensaje: CORREO_INCOMPLETO });
      else setError(errorDeAlta(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <MarcoAlta
      paso={1}
      titulo="Crea tu cuenta"
      descripcion="Solo necesitas tu nombre, tu correo y una contraseña. Tu tienda estará lista en unos minutos."
      continuar="Crear cuenta"
      enviando={enviando}
      error={error}
      onSubmit={continuar}
      pie={
        <p className="text-center text-[15px] text-alta-ink-body">
          ¿Ya tienes cuenta?{" "}
          <Link href="/login" className={`font-bold text-alta-ink underline ${FOCO}`}>
            Inicia sesión
          </Link>
        </p>
      }
    >
      <Campo etiqueta="Tu nombre" autoComplete="name" maxLength={120} value={datos.nombreDueno} onChange={campo("nombreDueno")} placeholder="Ej. Mariana López" error={errores.nombreDueno} />
      <Campo etiqueta="Correo electrónico" type="email" inputMode="email" autoComplete="email" value={datos.email} onChange={campo("email")} placeholder="nombre@correo.com" error={errores.email} />
      <Campo
        etiqueta="Contraseña"
        type={verContrasena ? "text" : "password"}
        autoComplete="new-password"
        autoCapitalize="none"
        spellCheck={false}
        value={datos.password}
        onChange={campo("password")}
        ayuda="Usa al menos 8 caracteres."
        error={errores.password}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
        <input type="checkbox" checked={verContrasena} onChange={(e) => setVerContrasena(e.target.checked)} className={`size-6 accent-alta-ink ${FOCO}`} />
        Mostrar contraseña
      </label>
    </MarcoAlta>
  );
}
