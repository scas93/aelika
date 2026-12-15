"use client";

import { useCallback, useEffect, useState } from "react";
import { actualizarMarca, fetchMarca, type MarcaNegocio } from "@/lib/api";
import { colorDeMarca, type ColorMarca } from "@/lib/marca";
import CampoLogo from "../marca/campo-logo";
import SelectorColor from "../marca/selector-color";
import { useLogo } from "../marca/use-logo";
import VistaPreviaTienda from "../marca/vista-previa";
import { errorDeAlta, type ErrorAlta } from "./errores";
import MarcoAlta from "./marco";
import { ETIQUETA, MensajeError } from "./ui";

/** Paso 4: logo (opcional) y color de la tienda. El logo se guarda al elegirlo; el color, al continuar. */
export default function PasoMarca({ token, correo, onListo, onSalir, onAtras }: { token: string; correo?: string; onListo: () => void; onSalir: () => void; onAtras?: () => void }) {
  const [marca, setMarca] = useState<MarcaNegocio | null>(null);
  const [color, setColor] = useState<ColorMarca>("TINTA");
  const [errorCarga, setErrorCarga] = useState<ErrorAlta | null>(null);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [aviso, setAviso] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const logo = useLogo(token, setMarca);

  const cargar = useCallback(async () => {
    try {
      const m = await fetchMarca(token);
      // Ya se terminó (en otra pestaña o equipo): no se repite.
      if (m.pasoAlta == null) return onListo();
      setErrorCarga(null);
      setMarca(m);
      setColor(colorDeMarca(m.colorMarca));
    } catch (err) {
      setErrorCarga(errorDeAlta(err));
    }
  }, [token, onListo]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  async function continuar() {
    if (logo.ocupado) return setAviso(true);
    setEnviando(true);
    setError(null);
    try {
      await actualizarMarca(token, { colorMarca: color, terminarPasoAlta: true });
      onListo();
    } catch (err) {
      setError(errorDeAlta(err));
      setEnviando(false);
    }
  }

  const comun = { paso: 4 as const, correo, titulo: "Dale tu estilo a la tienda", secundario: onAtras ? { texto: "Atrás", onClick: onAtras } : { texto: "Salir", onClick: onSalir } };

  if (!marca) {
    return (
      <MarcoAlta
        {...comun}
        descripcion={errorCarga ? "Tu negocio ya está creado. Falta cargar este paso." : "Cargando tu negocio..."}
        tituloError="No pudimos cargar tu negocio"
        error={errorCarga}
        onReintentar={() => void cargar()}
        continuar={null}
        onSubmit={() => undefined}
      />
    );
  }

  const vista = <VistaPreviaTienda nombre={marca.nombre} slug={marca.slug} logoUrl={marca.logoUrl} color={color} />;

  return (
    <MarcoAlta
      {...comun}
      descripcion="Sube tu logo y elige un color. Así la verán tus clientes."
      error={error}
      enviando={enviando}
      onSubmit={() => void continuar()}
      lateral={
        <>
          <p className="text-xs font-extrabold uppercase tracking-wider text-alta-violet-text">Vista previa</p>
          {vista}
        </>
      }
    >
      <div role="group" aria-labelledby="alta-logo" className="flex flex-col gap-2">
        <span id="alta-logo" className={`${ETIQUETA} flex items-baseline gap-2`}>
          Logo <small className="text-xs font-semibold text-alta-ink-muted">Opcional</small>
        </span>
        <CampoLogo nombre={marca.nombre} logoUrl={marca.logoUrl} logo={logo} />
        {aviso && logo.ocupado && <MensajeError>Espera a que termine de subir tu logo.</MensajeError>}
      </div>

      <div className="flex flex-col gap-2">
        <span className={ETIQUETA} aria-hidden="true">
          Color principal
        </span>
        <SelectorColor valor={color} onChange={setColor} />
        <p className="text-[13px] text-alta-ink-muted">Es el color de tus botones y detalles.</p>
      </div>

      {/* En computadora la vista previa va al lado (ver `lateral`). */}
      <div className="flex flex-col gap-2 lg:hidden">
        <span className={ETIQUETA}>Vista previa</span>
        {vista}
      </div>
    </MarcoAlta>
  );
}
