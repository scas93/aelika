"use client";

import { useCallback, useEffect, useState } from "react";
import { cambiarNombreAlta, fetchRevisionAlta } from "@/lib/api";
import { sinProtocolo } from "@/lib/resumen-alta";
import { errorDeAlta, type ErrorAlta } from "./errores";
import MarcoAlta from "./marco";
import { Campo } from "./ui";

/** «Cambiar» el negocio desde el paso 9: el nombre. La liga ya no se puede cambiar. */
export default function PasoNombre({ token, correo, onListo }: { token: string; correo?: string; onListo: () => void }) {
  const [nombre, setNombre] = useState<string | null>(null);
  const [liga, setLiga] = useState("");
  const [errorCarga, setErrorCarga] = useState<ErrorAlta | null>(null);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [intentado, setIntentado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fetchRevisionAlta(token);
      setErrorCarga(null);
      setLiga(sinProtocolo(r.url));
      setNombre((actual) => actual ?? r.negocio.nombre);
    } catch (err) {
      setErrorCarga(errorDeAlta(err));
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const comun = { paso: 3 as const, correo, titulo: "Cambia tu negocio", secundario: { texto: "Atrás", onClick: onListo } };

  if (nombre === null) {
    return (
      <MarcoAlta
        {...comun}
        descripcion="Cargando tu negocio..."
        tituloError="No pudimos cargar tu negocio"
        error={errorCarga}
        onReintentar={() => void cargar()}
        continuar={null}
        onSubmit={() => undefined}
      />
    );
  }

  const corto = nombre.trim().length < 2;

  async function continuar() {
    setIntentado(true);
    setError(null);
    if (corto) return;
    setEnviando(true);
    try {
      await cambiarNombreAlta(token, nombre!.trim());
      onListo();
    } catch (err) {
      setError(errorDeAlta(err));
      setEnviando(false);
    }
  }

  return (
    <MarcoAlta {...comun} descripcion="Corrige el nombre de tu negocio." error={error} enviando={enviando} onSubmit={() => void continuar()}>
      <Campo etiqueta="Nombre del negocio" maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} error={intentado && corto ? "Escribe el nombre de tu negocio." : null} />
      <Campo etiqueta="Tu liga" readOnly value={liga} ayuda="Tu liga no se puede cambiar." />
    </MarcoAlta>
  );
}
