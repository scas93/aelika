"use client";

import { useEffect, useState } from "react";
import {
  ApiError,
  fetchNegocio,
  GIROS_NEGOCIO,
  horarioSemanaVacio,
  updateNegocio,
  type GiroNegocio,
  type HorarioSemana,
} from "@/lib/api";
import HorarioEditor from "@/components/horario-editor";
import { horarioValido } from "@/lib/reglas-venta";
import Card from "../_components/Card";
import Button from "../_components/Button";

// A diferencia de las demás secciones (que reciben su slice de TenantSettings
// como prop desde un padre), esta es autocontenida — mismo patrón que
// PuntosEnvioSection: hace su propio fetchTenantSettings, sin depender de un
// estado compartido con otras subrutas de /dashboard/ajustes.
export default function NegocioSection({ token, puedeEditarGiro }: { token: string; puedeEditarGiro: boolean }) {
  const [mensajeBienvenida, setMensajeBienvenida] = useState("");
  const [horario, setHorario] = useState<HorarioSemana>(() => horarioSemanaVacio());
  const [ubicacion, setUbicacion] = useState("");
  // "" representa "sin especificar" (tenants creados antes de este campo) —
  // distinto de un GiroNegocio real, y solo se manda en el payload si quien edita
  // elige uno.
  const [giroNegocio, setGiroNegocio] = useState<GiroNegocio | "">("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const settings = await fetchNegocio(token);
        setMensajeBienvenida(settings.mensajeBienvenida);
        setHorario(settings.horarioAtencion ?? horarioSemanaVacio());
        setUbicacion(settings.ubicacion ?? "");
        setGiroNegocio(settings.giroNegocio ?? "");
      } catch (err) {
        setLoadError(err instanceof ApiError ? err.message : "No se pudo cargar la información del negocio");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!horarioValido(horario)) {
      setSaved(false);
      setError("Revisa el horario marcado antes de guardar.");
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const settings = await updateNegocio(token, {
        mensajeBienvenida,
        horarioAtencion: horario,
        ubicacion: ubicacion || undefined,
        giroNegocio: puedeEditarGiro ? giroNegocio || undefined : undefined,
      });
      setMensajeBienvenida(settings.mensajeBienvenida);
      setGiroNegocio(settings.giroNegocio ?? "");
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo guardar la información del negocio");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-admin-ink-soft">Cargando...</p>;
  }

  if (loadError) {
    return <p className="text-sm text-red-600">{loadError}</p>;
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Card>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Mensaje de bienvenida
          <textarea
            value={mensajeBienvenida}
            onChange={(e) => {
              setMensajeBienvenida(e.target.value);
              setSaved(false);
            }}
            rows={3}
            placeholder="¡Hola! ¿En qué te podemos ayudar?"
            className="admin-input min-h-[80px] resize-none"
          />
        </label>
      </Card>

      <Card className="flex flex-col gap-5">
        {puedeEditarGiro && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Giro del negocio
          <select
            value={giroNegocio}
            onChange={(e) => {
              setGiroNegocio(e.target.value as GiroNegocio | "");
              setSaved(false);
            }}
            className="admin-input"
          >
            <option value="">Sin especificar</option>
            {giroNegocio === "RETAIL" && <option value="RETAIL">Retail</option>}
            {GIROS_NEGOCIO.map((opcion) => (
              <option key={opcion.value} value={opcion.value}>
                {opcion.label}
              </option>
            ))}
          </select>
        </label>
        )}

        <HorarioEditor
          horario={horario}
          onChange={(value) => {
            setHorario(value);
            setSaved(false);
          }}
        />

        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Ubicación
          <input
            value={ubicacion}
            onChange={(e) => {
              setUbicacion(e.target.value);
              setSaved(false);
            }}
            placeholder="Av. Siempre Viva 123"
            className="admin-input"
          />
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {saved && !error && <p className="text-sm text-admin-green-dark">Guardado.</p>}

        <Button type="submit" disabled={saving} className="self-start">
          {saving ? "Guardando..." : "Guardar"}
        </Button>
      </Card>
    </form>
  );
}
