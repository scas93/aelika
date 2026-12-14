"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { IconAlertCircle } from "@tabler/icons-react";
import { PASOS, type NumeroPaso } from "./pasos";
import type { ErrorAlta } from "./errores";
import { BotonAlta, FOCO } from "./ui";

/** Marco común de cada paso: cabecera, indicador, aviso de error, panel con sus botones y pie. */
export default function MarcoAlta({
  paso,
  correo,
  titulo,
  descripcion,
  children,
  error,
  tituloError,
  onReintentar,
  secundario,
  continuar = "Continuar",
  enviando = false,
  onSubmit,
  pie,
  lateral,
}: {
  paso: NumeroPaso;
  /** Se muestra arriba a la derecha en computadora. */
  correo?: string;
  titulo: string;
  descripcion: ReactNode;
  children?: ReactNode;
  error?: ErrorAlta | null;
  tituloError?: string;
  /** Qué hace «Reintentar»; sin esto, vuelve a enviar el paso. */
  onReintentar?: () => void;
  secundario?: { texto: string; onClick: () => void };
  /** null = sin botón principal. */
  continuar?: string | null;
  enviando?: boolean;
  onSubmit: () => void;
  pie?: ReactNode;
  /** Columna a la derecha en computadora (vista previa del paso 4). */
  lateral?: ReactNode;
}) {
  // Sin botón principal no hay nada escrito que guardar.
  const sinGuardar = continuar !== null && (error?.reintentable ?? false);
  return (
    <main className="flex min-h-screen w-full flex-1 flex-col bg-alta-page font-alta text-alta-ink [color-scheme:light]">
      <header className="flex min-h-14 items-center justify-between gap-4 px-4 pb-2 pt-3 md:min-h-[72px] md:border-b md:border-alta-line md:bg-white md:px-8 md:py-0">
        <Image src="/marca/aelika-logo-color-claro.svg" alt="aelika" width={116} height={26} className="h-[26px] w-auto" priority />
        {correo && <span className="hidden truncate text-sm font-semibold text-alta-ink-muted md:block">{correo}</span>}
      </header>

      <div className={lateral ? "mx-auto flex w-full items-start justify-center lg:max-w-[1040px] lg:gap-12" : "flex flex-col"}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (continuar !== null && !enviando) onSubmit();
          }}
          className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-4 pb-8 pt-2 md:box-content md:px-8 md:py-12"
        >
          <div className="flex flex-col gap-2">
            <div className="flex justify-between gap-3 text-sm font-bold">
              <span>{PASOS[paso - 1].titulo}</span>
              <span className="font-semibold text-alta-ink-muted">
                Paso {paso} de {PASOS.length}
              </span>
            </div>
            <div role="progressbar" aria-label="Avance del alta" aria-valuemin={1} aria-valuemax={PASOS.length} aria-valuenow={paso} className="flex gap-1">
              {PASOS.map((p) => (
                <span key={p.numero} className={`h-1.5 flex-1 rounded-full ${p.numero < paso ? "bg-alta-ink" : p.numero === paso ? "bg-alta-violet" : "bg-alta-line"}`} />
              ))}
            </div>
            <p className="text-[13px] font-semibold text-alta-ink-muted">{sinGuardar ? "No se guardó tu último cambio" : "Guardamos tu avance"}</p>
          </div>

          {error && (
            <div role="alert" className="flex gap-3 rounded-[20px] bg-alta-pink-tint p-4">
              <IconAlertCircle size={20} className="shrink-0 text-alta-pink-text" aria-hidden="true" />
              <div className="flex flex-col items-start gap-1">
                <p className="text-[15px] font-bold text-alta-pink-text">{tituloError ?? (error.reintentable ? "No pudimos guardar tu avance" : "No pudimos continuar")}</p>
                <p className="text-sm text-alta-ink-body">{error.mensaje}</p>
                {error.reintentable && (
                  <button
                    type={onReintentar ? "button" : "submit"}
                    onClick={onReintentar}
                    className={`mt-2 min-h-10 rounded-full border border-alta-ink px-4 text-sm font-bold ${FOCO}`}
                  >
                    Reintentar
                  </button>
                )}
              </div>
            </div>
          )}

          <section className="flex flex-col gap-4 rounded-[20px] border border-alta-line bg-white px-4 py-6 md:px-6">
            <div className="flex flex-col gap-2">
              <h1 className="text-xl font-bold leading-tight">{titulo}</h1>
              <p className="text-[15px] leading-normal text-alta-ink-body">{descripcion}</p>
            </div>

            {children}

            {(secundario || continuar !== null) && (
              <div className="flex gap-3 md:justify-end">
                {secundario && (
                  <BotonAlta type="button" variante="secundario" onClick={secundario.onClick}>
                    {secundario.texto}
                  </BotonAlta>
                )}
                {continuar !== null && (
                  <BotonAlta type="submit" disabled={enviando}>
                    {enviando ? "Un momento..." : continuar}
                  </BotonAlta>
                )}
              </div>
            )}
          </section>
          {pie}
        </form>
      {lateral && (
        <aside aria-label="Vista previa" className="hidden w-[312px] shrink-0 flex-col items-center gap-3 py-12 lg:flex">
          {lateral}
        </aside>
      )}
      </div>
    </main>
  );
}
