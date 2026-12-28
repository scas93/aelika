"use client";

import { useEffect, useRef, useState } from "react";
import LogoGimnasio, { type FondoLogo } from "@/components/gimnasio/logo-gimnasio";
import { ApiError, guardarLogoGimnasio, quitarLogoGimnasio, type AjustesGimnasio } from "@/lib/api";
import { colorDeMarca, MAX_LOGO_BYTES } from "@/lib/marca";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";
import { ErrorBanner, TEXTO_SUAVE } from "../../ui";

export const MSG_LOGO_TIPO = "Ese tipo de archivo no se admite. Elige una imagen PNG o JPG.";
export const MSG_LOGO_PESO = "La imagen pesa más de 5 MB. Elige una más ligera.";
export const MSG_LOGO_DANADO = "No pudimos abrir la imagen: el archivo parece dañado. Elige otro.";

const OPCIONES: [FondoLogo | null, string][] = [
  [null, "Sin fondo"],
  ["CLARO", "Claro"],
  ["OSCURO", "Oscuro"],
];

type Guardado = Pick<AjustesGimnasio, "logoUrl" | "logoFondo">;

/** Logo de la tienda: se elige, se revisa en la vista previa (con el color de marca elegido) y hasta entonces se guarda. */
export default function LogoCard({ ajustes, token, onGuardado }: { ajustes: AjustesGimnasio; token: string; onGuardado: (g: Guardado) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [elegido, setElegido] = useState<{ archivo: File; url: string } | null>(null);
  const [fondo, setFondo] = useState<FondoLogo | null>(ajustes.logoFondo ?? null);
  const [ocupado, setOcupado] = useState<"guardando" | "quitando" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);
  const logoUrl = ajustes.logoUrl ?? null;
  const vista = elegido?.url ?? logoUrl;
  const cambiado = !!elegido || (!!logoUrl && fondo !== (ajustes.logoFondo ?? null));

  useEffect(() => {
    const url = elegido?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [elegido?.url]);

  function limpiar() {
    setError(null);
    setListo(null);
  }

  function elegir(archivo: File) {
    limpiar();
    if (!["image/png", "image/jpeg"].includes(archivo.type)) return setError(MSG_LOGO_TIPO);
    if (archivo.size > MAX_LOGO_BYTES) return setError(MSG_LOGO_PESO);
    setElegido({ archivo, url: URL.createObjectURL(archivo) });
  }

  async function ejecutar(tipo: "guardando" | "quitando", accion: () => Promise<AjustesGimnasio>, mensaje: string) {
    limpiar();
    setOcupado(tipo);
    try {
      const a = await accion();
      setElegido(null);
      setFondo(a.logoFondo ?? null);
      onGuardado({ logoUrl: a.logoUrl, logoFondo: a.logoFondo });
      setListo(mensaje);
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? (err.status === 413 ? MSG_LOGO_PESO : err.message) : "No pudimos guardar el cambio. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setOcupado(null);
    }
  }

  return (
    <Card className="flex flex-col gap-3 text-admin-ink">
      <h2 className="text-base font-bold">Logo</h2>
      <p className={TEXTO_SUAVE}>PNG o JPG de hasta 5 MB. Sin logo, la tienda muestra las iniciales.</p>

      <figure className="flex flex-col gap-1.5">
        <div data-testid="vista-previa-logo" data-marca={colorDeMarca(ajustes.colorMarca)} data-claro="" className="w-full max-w-[360px] overflow-hidden rounded-2xl border border-black/10 bg-[#f6f6f9] text-[#0b0b14]">
          <div className="flex items-center gap-3 border-b border-black/10 bg-white px-4 py-3">
            <LogoGimnasio
              nombre={ajustes.nombre}
              logoUrl={vista}
              fondo={fondo}
              onError={() => {
                if (!elegido) return;
                setElegido(null);
                setError(MSG_LOGO_DANADO);
              }}
            />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-bold">{ajustes.nombre}</span>
              <span className="text-xs font-semibold text-black/50">Clases y paquetes</span>
            </span>
          </div>
          <div className="m-3 rounded-xl bg-marca px-4 py-4 text-base font-extrabold text-marca-texto">Entrena con nosotros</div>
        </div>
        <figcaption className={TEXTO_SUAVE}>{cambiado ? "Así se verá en tu tienda. Todavía no lo guardas." : "Así se ve en tu tienda."}</figcaption>
      </figure>

      {vista && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Fondo del logo</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Fondo del logo">
            {OPCIONES.map(([valor, nombre]) => (
              <Button
                key={nombre}
                type="button"
                size="tabla"
                variant={fondo === valor ? "primary" : "secondary"}
                aria-pressed={fondo === valor}
                onClick={() => {
                  limpiar();
                  setFondo(valor);
                }}
              >
                {nombre}
              </Button>
            ))}
          </div>
          <p className={TEXTO_SUAVE}>Si tu logo es transparente y claro, elige «Oscuro».</p>
        </div>
      )}

      {error && <ErrorBanner texto={error} />}
      {listo && <p role="status" className="text-sm font-semibold text-admin-green-dark">{listo}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" disabled={!!ocupado} onClick={() => input.current?.click()}>
          {vista ? "Cambiar imagen" : "Elegir imagen"}
        </Button>
        {cambiado && (
          <>
            <Button type="button" disabled={!!ocupado} onClick={() => void ejecutar("guardando", () => guardarLogoGimnasio(token, elegido?.archivo ?? null, fondo), "Logo guardado.")}>
              {ocupado === "guardando" ? "Guardando..." : "Guardar logo"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!!ocupado}
              onClick={() => {
                limpiar();
                setElegido(null);
                setFondo(ajustes.logoFondo ?? null);
              }}
            >
              Cancelar
            </Button>
          </>
        )}
        {logoUrl && !elegido && (
          <Button type="button" variant="secondary" disabled={!!ocupado} onClick={() => void ejecutar("quitando", () => quitarLogoGimnasio(token), "Logo quitado. La tienda vuelve a las iniciales.")}>
            {ocupado === "quitando" ? "Quitando..." : "Quitar logo"}
          </Button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg"
          aria-label="Archivo del logo"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const archivo = e.target.files?.[0];
            e.target.value = ""; // permite volver a elegir el mismo archivo
            if (archivo) elegir(archivo);
          }}
        />
      </div>
    </Card>
  );
}
