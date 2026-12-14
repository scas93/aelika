"use client";

import { useEffect, useId, useState } from "react";
import { IconCheck, IconCircleCheck } from "@tabler/icons-react";
import { ApiError, checkSlugAvailability, crearNegocioAlta, type Session } from "@/lib/api";
import { slugify } from "@/lib/slug";
import { ligaTienda } from "@/lib/liga";
import MarcoAlta from "./marco";
import { borde, Campo, ETIQUETA, MensajeError } from "./ui";
import { errorDeAlta, type ErrorAlta } from "./errores";

const PATRON = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Solo «Retail» se puede elegir; los demás se anuncian. La letra ocupa el lugar de la imagen de cada giro. */
const GIROS = [
  { value: "RETAIL", nombre: "Retail", letra: "R", tinte: "bg-alta-blue-tint text-alta-blue-text" },
  { value: null, nombre: "Gimnasios", letra: "G", tinte: "bg-alta-violet-tint text-alta-violet-text" },
  { value: null, nombre: "Salones", letra: "S", tinte: "bg-alta-pink-tint text-alta-pink-text" },
  { value: null, nombre: "B2B", letra: "B", tinte: "bg-alta-sunken text-alta-ink" },
] as const;

const MENSAJES = {
  DISPONIBLE: "Disponible",
  EN_USO: "Ya está en uso. Prueba con otro nombre.",
  RESERVADO: "Ese nombre está reservado. Prueba con otro.",
  INVALIDO: "Usa de 3 a 60 letras minúsculas, números y guiones.",
  SIN_REVISAR: "No pudimos revisar la disponibilidad. La confirmamos al continuar.",
} as const;

type Estado = keyof typeof MENSAJES | "REVISANDO" | null;

/** Paso 3: nombre, liga y giro. Al confirmar se crea el negocio y la liga queda definitiva. */
export default function PasoNegocio({
  token,
  correo,
  onCreado,
  onSalir,
  onAltaTerminada,
}: {
  token: string;
  correo?: string;
  onCreado: (session: Session) => void;
  onSalir: () => void;
  /** El token del alta ya no sirve (venció o el negocio ya existe): hay que iniciar sesión. */
  onAltaTerminada: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [slugManual, setSlugManual] = useState<string | null>(null);
  const [giro, setGiro] = useState<"RETAIL" | null>("RETAIL");
  const [revisado, setRevisado] = useState<{ slug: string; estado: keyof typeof MENSAJES } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [intentado, setIntentado] = useState(false);
  const idLiga = useId();

  // La liga sigue al nombre hasta que se edita a mano.
  const slug = slugManual ?? slugify(nombre).slice(0, 60);
  const formatoValido = slug.length >= 3 && slug.length <= 60 && PATRON.test(slug);
  const estado: Estado = !slug ? null : !formatoValido ? "INVALIDO" : revisado?.slug === slug ? revisado.estado : "REVISANDO";

  useEffect(() => {
    if (!formatoValido) return;
    let cancelado = false;
    const t = setTimeout(async () => {
      let resultado: keyof typeof MENSAJES;
      try {
        const r = await checkSlugAvailability(slug);
        resultado = r.available ? "DISPONIBLE" : (r.motivo ?? "EN_USO");
      } catch {
        // Sin red o con límite excedido no se bloquea: el servidor decide al continuar.
        resultado = "SIN_REVISAR";
      }
      if (!cancelado) setRevisado({ slug, estado: resultado });
    }, 400);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [slug, formatoValido]);

  async function continuar() {
    setIntentado(true);
    setError(null);
    // Con la liga aún en revisión (o sin poder revisarla) se envía: el servidor decide.
    if (nombre.trim().length < 2 || !slug || estado === "EN_USO" || estado === "RESERVADO" || estado === "INVALIDO") return;
    setEnviando(true);
    try {
      onCreado(await crearNegocioAlta(token, { nombreNegocio: nombre, slug, giroNegocio: "RETAIL" }));
    } catch (err) {
      setEnviando(false);
      if (err instanceof ApiError && err.status === 401) return onAltaTerminada();
      // Otra persona ganó la liga: se marca en el campo y se conserva todo lo escrito.
      if (err instanceof ApiError && err.code === "SLUG_OCUPADO") return setRevisado({ slug, estado: "EN_USO" });
      setError(errorDeAlta(err));
    }
  }

  const errorNombre = intentado && nombre.trim().length < 2 ? "Escribe el nombre de tu negocio." : null;
  const errorLiga = estado === "EN_USO" || estado === "RESERVADO" || estado === "INVALIDO" ? MENSAJES[estado] : intentado && !slug ? "Elige tu liga." : null;
  const nota = estado === "REVISANDO" ? "Revisando disponibilidad..." : estado === "SIN_REVISAR" ? MENSAJES.SIN_REVISAR : null;

  return (
    <MarcoAlta
      paso={3}
      correo={correo}
      titulo="Cuéntanos de tu negocio"
      descripcion="Con esto armamos tu tienda. Puedes cambiarlo después."
      secundario={{ texto: "Salir", onClick: onSalir }}
      enviando={enviando}
      error={error}
      onSubmit={continuar}
    >
      <Campo etiqueta="Nombre del negocio" maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Panadería La Espiga" error={errorNombre} />

      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={idLiga} className={ETIQUETA}>
            Tu liga
          </label>
          <div
            className={`flex h-[52px] items-center gap-1.5 rounded-xl border px-4 text-[17px] font-medium focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-alta-focus ${borde(
              errorLiga ? "error" : estado === "DISPONIBLE" ? "ok" : "neutral",
            )}`}
          >
            <span className="shrink-0 font-semibold text-alta-ink-muted">{ligaTienda()}</span>
            <input
              id={idLiga}
              aria-invalid={errorLiga ? true : undefined}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={slug}
              // Se permite el guion final mientras se escribe.
              onChange={(e) => setSlugManual(e.target.value.toLowerCase().replace(/\s+/g, "-"))}
              placeholder="tu-negocio"
              className="w-full min-w-0 bg-transparent text-alta-ink outline-none placeholder:text-alta-ink-subtle"
            />
          </div>
          {errorLiga ? (
            <MensajeError>{errorLiga}</MensajeError>
          ) : estado === "DISPONIBLE" ? (
            <p role="status" className="flex items-center gap-1.5 text-[13px] font-semibold text-alta-success">
              <IconCircleCheck size={17} aria-hidden="true" />
              {MENSAJES.DISPONIBLE}
            </p>
          ) : (
            nota && (
              <p role="status" className="text-[13px] text-alta-ink-muted">
                {nota}
              </p>
            )
          )}
        </div>
        <p className="text-sm text-alta-ink-body">Tu liga no se puede cambiar después.</p>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-bold uppercase tracking-[0.1em] text-alta-accent-text">Elige tu tipo de negocio</legend>
        <div className="grid gap-2.5 md:grid-cols-2">
          {GIROS.map((g) => {
            const activo = g.value !== null && giro === g.value;
            return (
              <label
                key={g.nombre}
                className={`relative flex min-h-[60px] items-center gap-2.5 rounded-2xl border p-1.5 pr-2 text-[15px] font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-alta-focus ${
                  g.value === null
                    ? "cursor-not-allowed border-alta-line bg-alta-sunken text-alta-ink-muted"
                    : activo
                      ? "cursor-pointer border-alta-ink bg-alta-ink text-white shadow-[0_14px_30px_rgba(11,11,20,0.12)]"
                      : "cursor-pointer border-alta-line bg-white text-alta-ink"
                }`}
              >
                <input type="radio" name="giro" aria-label={g.nombre} className="sr-only" disabled={g.value === null} checked={activo} onChange={() => setGiro(g.value)} />
                <span aria-hidden="true" className={`flex size-[46px] shrink-0 items-center justify-center rounded-[11px] font-extrabold ${g.tinte} ${g.value === null ? "opacity-55" : ""}`}>
                  {g.letra}
                </span>
                <span className="flex-1">{g.nombre}</span>
                {activo && (
                  <span aria-hidden="true" className="flex size-[26px] items-center justify-center rounded-full bg-alta-violet text-white">
                    <IconCheck size={16} stroke={3} />
                  </span>
                )}
                {g.value === null && <span className="rounded-full border border-alta-line bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-alta-ink">Próximamente</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
    </MarcoAlta>
  );
}
