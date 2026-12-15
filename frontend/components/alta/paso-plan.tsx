"use client";

import { useCallback, useEffect, useState } from "react";
import { elegirPlanAlta, fetchPlanAlta, type PlanAlta } from "@/lib/api";
import { fechaLarga, precioAlMes } from "@/lib/resumen-alta";
import Aviso from "./aviso";
import { errorDeAlta, type ErrorAlta } from "./errores";
import MarcoAlta from "./marco";
import { FOCO } from "./ui";

/** Paso 8: el plan con el que seguirá. No se pide tarjeta ni se cobra nada. */
export default function PasoPlan({ token, correo, onListo, onAtras, onTerminado }: { token: string; correo?: string; onListo: () => void; onAtras: () => void; onTerminado: () => void }) {
  const [datos, setDatos] = useState<PlanAlta | null>(null);
  const [planId, setPlanId] = useState<string | null>(null);
  const [errorCarga, setErrorCarga] = useState<ErrorAlta | null>(null);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const d = await fetchPlanAlta(token);
      // Ya se terminó el alta (en otra pestaña o equipo): no se repite.
      if (d.pasoAlta == null) return onTerminado();
      setErrorCarga(null);
      setDatos(d);
      setPlanId((actual) => actual ?? d.planId);
    } catch (err) {
      setErrorCarga(errorDeAlta(err));
    }
  }, [token, onTerminado]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const comun = { paso: 8 as const, correo, secundario: { texto: "Atrás", onClick: onAtras } };

  if (!datos) {
    return (
      <MarcoAlta
        {...comun}
        titulo="Tu plan"
        descripcion={errorCarga ? "Tu negocio ya está creado. Falta cargar este paso." : "Cargando los planes..."}
        tituloError="No pudimos cargar los planes"
        error={errorCarga}
        onReintentar={() => void cargar()}
        continuar={null}
        onSubmit={() => undefined}
      />
    );
  }

  const { prueba, planes } = datos;
  const elegido = planes.find((p) => p.id === planId);

  async function continuar() {
    setError(null);
    setEnviando(true);
    try {
      // Sin planes publicados no hay nada que guardar, pero el paso se completa.
      await elegirPlanAlta(token, planId);
      onListo();
    } catch (err) {
      setError(errorDeAlta(err));
      setEnviando(false);
    }
  }

  const filas: [string, string][] = [
    ...(prueba
      ? ([
          ["Duración de la prueba", `${prueba.dias} días`],
          ["Si publicas hoy, termina el", fechaLarga(prueba.termina)],
        ] as [string, string][])
      : []),
    ["Cobro hoy", "$0.00"],
    ...(elegido ? [[prueba ? "Después de la prueba" : "Precio mensual", precioAlMes(elegido.precioMensual)] as [string, string]] : []),
  ];

  return (
    <MarcoAlta
      {...comun}
      titulo={prueba ? "Empieza tu prueba gratis" : "Elige tu plan"}
      descripcion={prueba ? `${prueba.dias} días para probar todo, sin tarjeta. Elige el plan con el que seguirás después.` : "Elige el plan mensual de tu tienda."}
      error={error}
      enviando={enviando}
      onSubmit={() => void continuar()}
    >
      {planes.length === 0 ? (
        <Aviso tono="info" titulo="Todavía no hay planes para elegir">
          Puedes continuar y publicar tu tienda.
        </Aviso>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-bold text-alta-ink-body">Elige tu plan mensual</legend>
          {planes.map((p) => (
            <label key={p.id} className="flex min-h-10 cursor-pointer items-center gap-3">
              <input type="radio" name="plan" checked={p.id === planId} onChange={() => setPlanId(p.id)} className={`size-6 shrink-0 accent-alta-ink ${FOCO}`} />
              <span className="text-base">
                {p.nombre} · {precioAlMes(p.precioMensual)}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {prueba && <p className="text-sm text-alta-ink-body">No pagas nada hasta que termine tu prueba.</p>}
      <dl className="flex flex-col">
        {filas.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-alta-line py-3 text-[15px] last:border-b-0">
            <dt className="font-semibold text-alta-ink-muted">{k}</dt>
            <dd className="text-right font-bold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-alta-ink-body">No pedimos tarjeta.</p>
    </MarcoAlta>
  );
}
