"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchRevisionAlta, publicarDespues, publicarTienda, type PasoFaltante, type RevisionAlta } from "@/lib/api";
import { colorDeMarca, COLORES_MARCA } from "@/lib/marca";
import { fechaLarga, precioAlMes, resumenHorario, resumenPedidos, sinProtocolo } from "@/lib/resumen-alta";
import Aviso from "./aviso";
import DialogoPublicar from "./dialogo";
import { errorDeAlta, type ErrorAlta } from "./errores";
import MarcoAlta from "./marco";
import { FOCO } from "./ui";

/** Qué bloque se quiere cambiar: el 3 es el nombre del negocio; los demás, el paso del mismo número. */
export type PasoEditable = 3 | 4 | 5 | 6 | 7 | 8;

interface Bloque {
  nombre: string;
  valor: string;
  notas?: string[];
  cambiar?: PasoEditable;
}

function bloques(r: RevisionAlta): Bloque[] {
  const color = COLORES_MARCA.find((c) => c.value === colorDeMarca(r.marca.color))!.nombre;
  const [horario = "Sin configurar", ...restoHorario] = resumenHorario(r.venta.horarioAtencion);
  const { efectivo, tarjeta, tarjetaPendiente } = r.cobro;
  const canales = [r.avisos.correo && "Correo", r.avisos.telegram && "Telegram"].filter(Boolean).join(" y ");
  const telegram = r.avisos.telegramConectado ? "Telegram conectado" : "Telegram sin conectar";
  const precio = r.plan && `${r.plan.nombre} a ${precioAlMes(r.plan.precioMensual)}`;
  return [
    { nombre: "Cuenta", valor: r.email },
    { nombre: "Negocio", valor: `${r.negocio.nombre} · Retail`, cambiar: 3 },
    { nombre: "Liga", valor: sinProtocolo(r.url) },
    { nombre: "Marca", valor: color, notas: [r.marca.logoUrl ? "Con tu logo" : "Sin logo, usamos tus iniciales"], cambiar: 4 },
    { nombre: "Cómo vendes", valor: "Recoger en tienda", notas: [resumenPedidos(r.venta.anticipacionPickupMinutos, r.venta.diasMaxAgendarPickup)], cambiar: 5 },
    { nombre: "Horario", valor: horario, notas: restoHorario, cambiar: 5 },
    {
      nombre: "Cómo cobras",
      valor: efectivo && tarjeta ? "Pago al recoger y pago en línea" : tarjeta ? "Pago en línea" : efectivo ? "Pago al recoger" : "Sin método de pago",
      notas: tarjetaPendiente ? ["La tarjeta aparecerá cuando Stripe habilite tus cobros"] : [],
      cambiar: 6,
    },
    { nombre: "Avisos", valor: canales || "Sin avisos", notas: [[r.avisos.correo, telegram].filter(Boolean).join(" · ")], cambiar: 7 },
    {
      nombre: "Plan",
      valor: r.prueba ? `Prueba de ${r.prueba.dias} días` : (r.plan?.nombre ?? "Sin plan"),
      notas: r.prueba
        ? [`Sin tarjeta. Termina el ${fechaLarga(r.prueba.termina)}.${precio ? ` Después, ${precio}.` : ""}`]
        : r.plan
          ? [`${precioAlMes(r.plan.precioMensual)}. No pedimos tarjeta.`]
          : [],
      cambiar: 8,
    },
  ];
}

/** Paso 9: resumen de lo elegido y publicación. */
export default function PasoRevisar({
  token,
  correo,
  onAtras,
  onCambiar,
  onPublicada,
  onDespues,
  onTerminado,
}: {
  token: string;
  correo?: string;
  onAtras: () => void;
  onCambiar: (paso: PasoEditable) => void;
  onPublicada: () => void;
  onDespues: () => void;
  onTerminado: () => void;
}) {
  const [datos, setDatos] = useState<RevisionAlta | null>(null);
  const [errorCarga, setErrorCarga] = useState<ErrorAlta | null>(null);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [faltan, setFaltan] = useState<PasoFaltante[] | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const enCurso = useRef(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fetchRevisionAlta(token);
      if (r.estadoTienda === "PUBLICADA" || r.pasoAlta == null) return onTerminado();
      setErrorCarga(null);
      setDatos(r);
    } catch (err) {
      setErrorCarga(errorDeAlta(err));
    }
  }, [token, onTerminado]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const comun = { paso: 9 as const, correo, titulo: "Revisa y publica", secundario: { texto: "Atrás", onClick: onAtras } };

  if (!datos) {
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

  function pedirPublicar() {
    setError(null);
    if (datos!.faltan.length > 0) return setFaltan(datos!.faltan);
    setConfirmando(true);
  }

  async function publicar() {
    if (enCurso.current) return;
    enCurso.current = true;
    setEnviando(true);
    setError(null);
    try {
      await publicarTienda(token);
      onPublicada();
    } catch (err) {
      enCurso.current = false;
      setEnviando(false);
      setConfirmando(false);
      if (err instanceof ApiError && err.code === "FALTAN_PASOS") return setFaltan((err.datos?.faltan as PasoFaltante[]) ?? datos!.faltan);
      setError(errorDeAlta(err));
    }
  }

  async function despues() {
    setError(null);
    try {
      await publicarDespues(token);
      onDespues();
    } catch (err) {
      setError(errorDeAlta(err));
    }
  }

  return (
    <>
      <MarcoAlta
        {...comun}
        descripcion="Revisa que todo esté bien. Después de publicar puedes cambiar tus datos, menos tu liga."
        continuar="Publicar tienda"
        enviando={enviando}
        error={error}
        tituloError="No pudimos publicar tu tienda"
        onReintentar={() => void publicar()}
        onSubmit={pedirPublicar}
        pie={
          <button type="button" onClick={() => void despues()} className={`self-center text-sm font-bold underline ${FOCO}`}>
            Publicar después e ir a mi panel
          </button>
        }
      >
        <dl className="flex flex-col">
          {bloques(datos).map((b) => (
            <div key={b.nombre} className="flex items-center justify-between gap-4 border-b border-alta-line py-3 last:border-b-0">
              <div className="min-w-0">
                <dt className="text-[13px] font-semibold text-alta-ink-muted">{b.nombre}</dt>
                <dd className="break-words text-[15px] font-bold">{b.valor}</dd>
                {b.notas?.filter(Boolean).map((n) => (
                  <dd key={n} className="break-words text-[13px] text-alta-ink-muted">
                    {n}
                  </dd>
                ))}
              </div>
              {b.cambiar && (
                <button type="button" aria-label={`Cambiar ${b.nombre.toLowerCase()}`} onClick={() => onCambiar(b.cambiar!)} className={`min-h-10 shrink-0 text-sm font-bold underline ${FOCO}`}>
                  Cambiar
                </button>
              )}
            </div>
          ))}
        </dl>
        {faltan && faltan.length > 0 && (
          <Aviso tono="error" titulo="Todavía no puedes publicar">
            Completa esto primero:{" "}
            {faltan.map((f) => (
              <button key={f.paso} type="button" onClick={() => onCambiar(f.paso as PasoEditable)} className="mr-3 font-bold underline">
                Paso {f.paso}: {f.titulo}
              </button>
            ))}
          </Aviso>
        )}
        <p className="text-sm text-alta-ink-body">¿Todavía no quieres publicar? Tu tienda queda guardada como borrador.</p>
      </MarcoAlta>
      {confirmando && <DialogoPublicar enviando={enviando} onPublicar={() => void publicar()} onCerrar={() => setConfirmando(false)} />}
    </>
  );
}
