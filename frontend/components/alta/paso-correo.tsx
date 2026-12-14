"use client";

import { useEffect, useState } from "react";
import { ApiError, reenviarCodigoVerificacion, verificarCorreo, type SesionAlta } from "@/lib/api";
import MarcoAlta from "./marco";
import { borde, FOCO, MensajeError } from "./ui";
import { errorDeAlta, type ErrorAlta } from "./errores";

const ESPERA_SEG = 60;
const ERRORES_DE_CODIGO = ["CODIGO_INCORRECTO", "CODIGO_VENCIDO", "CODIGO_AGOTADO"];

/** Paso 2: escribir el código, pedir otro o regresar a cambiar el correo. */
export default function PasoCorreo({
  registroId,
  email,
  onVerificado,
  onCorregir,
}: {
  registroId: string;
  email: string;
  onVerificado: (sesion: SesionAlta) => void;
  onCorregir: () => void;
}) {
  const [codigo, setCodigo] = useState("");
  const [enfocado, setEnfocado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [errorCodigo, setErrorCodigo] = useState<string | null>(null);
  const [error, setError] = useState<(ErrorAlta & { deReenvio?: boolean }) | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [espera, setEspera] = useState(0);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  function limpiar() {
    setError(null);
    setErrorCodigo(null);
    setAviso(null);
  }

  async function confirmar() {
    limpiar();
    if (codigo.length < 6) return setErrorCodigo("Escribe los 6 dígitos del código.");
    setEnviando(true);
    try {
      onVerificado(await verificarCorreo({ registroId, codigo }));
    } catch (err) {
      if (err instanceof ApiError && ERRORES_DE_CODIGO.includes(err.code ?? "")) setErrorCodigo(err.message);
      else setError(errorDeAlta(err));
      setEnviando(false);
    }
  }

  async function reenviar() {
    limpiar();
    try {
      const r = await reenviarCodigoVerificacion(registroId);
      setCodigo("");
      setEspera(r.reenviarEnSegundos);
      setAviso("Te enviamos un código nuevo. El anterior ya no sirve.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setEspera(Math.min(Number(err.datos?.reintentarEnSegundos) || ESPERA_SEG, ESPERA_SEG));
      }
      setError({ ...errorDeAlta(err), deReenvio: true });
    }
  }

  return (
    <MarcoAlta
      paso={2}
      correo={email}
      titulo="Revisa tu correo"
      descripcion="Escribe el código de 6 dígitos para confirmar que el correo es tuyo."
      secundario={{ texto: "Cambiar correo", onClick: onCorregir }}
      continuar="Verificar correo"
      enviando={enviando}
      error={error}
      onReintentar={error?.deReenvio ? reenviar : undefined}
      onSubmit={confirmar}
    >
      <div className="flex flex-col gap-2">
        {/* Un solo campo (pegar y autocompletar el código funcionan) pintado como seis casillas. */}
        <div className="relative flex w-full gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={i}
              aria-hidden="true"
              className={`flex h-[60px] max-w-12 flex-1 items-center justify-center rounded-xl border bg-white text-2xl font-bold ${borde(errorCodigo ? "error" : "neutral")} ${
                enfocado && i === Math.min(codigo.length, 5) ? "outline-2 outline-offset-2 outline-alta-focus" : ""
              }`}
            >
              {codigo[i] ?? ""}
            </span>
          ))}
          <input
            aria-label="Código de 6 dígitos"
            aria-invalid={errorCodigo ? true : undefined}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={codigo}
            onFocus={() => setEnfocado(true)}
            onBlur={() => setEnfocado(false)}
            onChange={(e) => {
              setErrorCodigo(null);
              setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6));
            }}
            className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
          />
        </div>
        {errorCodigo && <MensajeError>{errorCodigo}</MensajeError>}
        <p className="text-sm leading-normal text-alta-ink-body">
          Lo mandamos a <strong className="break-all text-alta-ink">{email}</strong>. El código vence en 10 minutos.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4">
        <button type="button" onClick={reenviar} disabled={espera > 0} className={`min-h-11 text-[15px] font-bold underline disabled:text-alta-ink-subtle disabled:no-underline ${FOCO}`}>
          {espera > 0 ? `Pedir otro código (${espera} s)` : "Pedir otro código"}
        </button>
        <span className="text-[13px] text-alta-ink-muted">Revisa también tu carpeta de spam.</span>
      </div>
      {aviso && (
        <p role="status" className="text-sm font-semibold text-alta-success">
          {aviso}
        </p>
      )}
    </MarcoAlta>
  );
}
