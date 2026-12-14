"use client";

import { useRef, useState } from "react";
import { ApiError, quitarLogo, subirLogo, type MarcaNegocio } from "@/lib/api";
import { errorDeArchivoLogo } from "@/lib/marca";

export interface ErrorLogo {
  mensaje: string;
  /** Falló la red o el servidor: se puede repetir sin volver a elegir el archivo. */
  reintentable: boolean;
}

/** Subir y quitar el logo. Se guarda en cuanto se elige; `ocupado` evita dos operaciones a la vez. */
export function useLogo(token: string, onCambio: (marca: MarcaNegocio) => void) {
  const [ocupado, setOcupado] = useState<"subiendo" | "quitando" | null>(null);
  const [error, setError] = useState<ErrorLogo | null>(null);
  const enCurso = useRef(false);
  const ultima = useRef<(() => void) | null>(null);

  async function ejecutar(tipo: "subiendo" | "quitando", accion: () => Promise<MarcaNegocio>) {
    if (enCurso.current) return;
    enCurso.current = true;
    ultima.current = () => void ejecutar(tipo, accion);
    setOcupado(tipo);
    setError(null);
    try {
      onCambio(await accion());
    } catch (err) {
      const rechazado = err instanceof ApiError && err.status < 500;
      const accionTexto = tipo === "subiendo" ? "subir" : "quitar";
      setError({ mensaje: rechazado ? err.message : `No pudimos ${accionTexto} tu logo. Revisa tu conexión.`, reintentable: !rechazado });
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
  }

  return {
    ocupado,
    error,
    subir(file: File) {
      const invalido = errorDeArchivoLogo(file);
      if (invalido) return setError({ mensaje: invalido, reintentable: false });
      void ejecutar("subiendo", () => subirLogo(token, file));
    },
    quitar: () => void ejecutar("quitando", () => quitarLogo(token)),
    reintentar: () => ultima.current?.(),
  };
}
