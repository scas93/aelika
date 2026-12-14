"use client";

import { useEffect, useState } from "react";
import { ApiError, fetchTenantSettings, updateTenantSettings } from "@/lib/api";
import Card from "../_components/Card";
import Button from "../_components/Button";
import { ANTICIPACIONES, HORIZONTES, horizontesPermitidos } from "@/lib/reglas-venta";

// Reglas de entrega del menudeo (B2C): anticipación mínima por método y cuántos días hacia adelante puede agendar el
// cliente. 0 = sin regla / solo hoy. La anticipación se guarda en minutos y se captura con una unidad (minutos u horas). El checkout solo ofrece las opciones que las cumplen y el servidor las re-valida.
type Unidad = "min" | "h";
interface CampoTiempo {
  valor: string;
  unidad: Unidad;
}

// Muestra los minutos guardados en la unidad más natural: horas si son un múltiplo exacto de 60, si no minutos.
function deMinutos(total: number): CampoTiempo {
  return total > 0 && total % 60 === 0 ? { valor: String(total / 60), unidad: "h" } : { valor: String(total), unidad: "min" };
}

function aMinutos(c: CampoTiempo): number {
  return Math.round(Number(c.valor) * (c.unidad === "h" ? 60 : 1));
}

const MAX_MINUTOS = 10080; // 7 días

export default function ReglasEntregaSection({ token }: { token: string }) {
  const [pickup, setPickup] = useState<CampoTiempo>({ valor: "0", unidad: "min" });
  const [domicilio, setDomicilio] = useState<CampoTiempo>({ valor: "0", unidad: "min" });
  const [diasPickup, setDiasPickup] = useState("0");
  const [diasDomicilio, setDiasDomicilio] = useState("0");
  // Recoger en tienda ofrece las opciones del alta; «Otra» / «Otro número» conserva cualquier valor anterior.
  const [otraAnticipacion, setOtraAnticipacion] = useState(false);
  const [otroHorizonte, setOtroHorizonte] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchTenantSettings(token)
      .then((s) => {
        setPickup(deMinutos(s.anticipacionPickupMinutos ?? 0));
        setDomicilio(deMinutos(s.anticipacionDomicilioMinutos ?? 0));
        setDiasPickup(String(s.diasMaxAgendarPickup ?? 0));
        setDiasDomicilio(String(s.diasMaxAgendarDomicilio ?? 0));
        const min = s.anticipacionPickupMinutos ?? 0;
        setOtraAnticipacion(min !== 0 && !ANTICIPACIONES.some((a) => a.minutos === min));
        setOtroHorizonte(!HORIZONTES.includes(s.diasMaxAgendarPickup ?? 0));
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "No se pudieron cargar las reglas de entrega"))
      .finally(() => setLoading(false));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const minPickup = aMinutos(pickup);
    const minDomicilio = aMinutos(domicilio);
    if ([minPickup, minDomicilio].some((m) => !Number.isFinite(m) || m < 0 || m > MAX_MINUTOS)) {
      setError("La anticipación debe ser un tiempo entre 0 y 7 días.");
      return;
    }
    setSaving(true);
    try {
      await updateTenantSettings(token, {
        anticipacionPickupMinutos: minPickup,
        anticipacionDomicilioMinutos: minDomicilio,
        diasMaxAgendarPickup: Number(diasPickup),
        diasMaxAgendarDomicilio: Number(diasDomicilio),
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudieron guardar las reglas de entrega");
    } finally {
      setSaving(false);
    }
  }

  const campoTiempo = (etiqueta: string, c: CampoTiempo, set: (c: CampoTiempo) => void) => (
    <div className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
      <label htmlFor={etiqueta}>{etiqueta}</label>
      <div className="flex gap-2">
        <input
          id={etiqueta}
          type="number"
          min={0}
          step={1}
          required
          value={c.valor}
          onChange={(e) => {
            set({ ...c, valor: e.target.value });
            setSaved(false);
          }}
          className="admin-input min-w-0 flex-1"
        />
        <select
          aria-label={`${etiqueta}: unidad`}
          value={c.unidad}
          onChange={(e) => {
            set({ ...c, unidad: e.target.value as Unidad });
            setSaved(false);
          }}
          className="admin-input w-32"
        >
          <option value="min">minutos</option>
          <option value="h">horas</option>
        </select>
      </div>
      <span className="text-xs font-normal text-admin-ink-soft">
        Ej. 15 minutos, 75 minutos (1 h 15 min), 2 horas, 24 horas. Con 0 el cliente puede pedir lo antes posible: el
        sistema siempre deja 15 minutos de margen.
      </span>
    </div>
  );

  const campoDias = (etiqueta: string, ayuda: string, valor: string, set: (v: string) => void, max: number) => (
    <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
      {etiqueta}
      <input
        type="number"
        min={0}
        max={max}
        step={1}
        required
        value={valor}
        onChange={(e) => {
          set(e.target.value);
          setSaved(false);
        }}
        className="admin-input"
      />
      <span className="text-xs font-normal text-admin-ink-soft">{ayuda}</span>
    </label>
  );

  const minutosPickup = aMinutos(pickup);
  const horizontes = horizontesPermitidos(minutosPickup);
  // Con una anticipación muy larga, un horizonte guardado puede dejar de estar en la lista: se edita como número.
  const horizonteLibre = otroHorizonte || !horizontes.includes(Number(diasPickup));

  function elegirAnticipacion(valor: string) {
    setSaved(false);
    setOtraAnticipacion(valor === "otra");
    if (valor === "otra") return;
    const minutos = Number(valor);
    setPickup(deMinutos(minutos));
    const permitidos = horizontesPermitidos(minutos);
    if (!otroHorizonte && !permitidos.includes(Number(diasPickup))) setDiasPickup(String(permitidos[0]));
  }

  function elegirHorizonte(valor: string) {
    setSaved(false);
    setOtroHorizonte(valor === "otro");
    if (valor !== "otro") setDiasPickup(valor);
  }

  return (
    <Card>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div>
          <h2 className="text-sm font-extrabold text-admin-ink">Reglas de entrega</h2>
          <p className="text-sm text-admin-ink-soft">
            Define con cuánta anticipación deben pedir tus clientes y cuántos días pueden elegir.
          </p>
        </div>

        {loading ? (
          <p className="text-sm text-admin-ink-soft">Cargando...</p>
        ) : (
          <>
            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-extrabold text-admin-ink">Pickup</h3>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
                Anticipación por pedido
                <select className="admin-input" value={otraAnticipacion ? "otra" : String(minutosPickup)} onChange={(e) => elegirAnticipacion(e.target.value)}>
                  <option value="0">Sin anticipación</option>
                  {ANTICIPACIONES.map((a) => (
                    <option key={a.minutos} value={a.minutos}>
                      {a.nombre}
                    </option>
                  ))}
                  <option value="otra">Otra</option>
                </select>
              </label>
              {otraAnticipacion && campoTiempo("Anticipación mínima para pickup", pickup, setPickup)}
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
                Hasta cuánto en el futuro pueden pedir
                <select className="admin-input" value={horizonteLibre ? "otro" : diasPickup} onChange={(e) => elegirHorizonte(e.target.value)}>
                  {horizontes.map((d) => (
                    <option key={d} value={d}>
                      {d} días
                    </option>
                  ))}
                  <option value="otro">Otro número</option>
                </select>
              </label>
              <p className="-mt-2 text-xs text-admin-ink-soft">Se cuenta desde el primer día disponible.</p>
              {horizonteLibre &&
                campoDias("Días disponibles para agendar pickup", "Cuántos días se ofrecen contando desde el primer día disponible (ej. con 48 h de anticipación, desde pasado mañana). 0 = solo ese día.", diasPickup, setDiasPickup, 30)}
            </div>
            <div className="flex flex-col gap-3 border-t border-black/10 pt-4">
              <h3 className="text-sm font-extrabold text-admin-ink">Envío a domicilio</h3>
              {campoTiempo("Anticipación mínima para envío a domicilio", domicilio, setDomicilio)}
              {campoDias("Días disponibles para agendar envío a domicilio", "Cuántos días se ofrecen contando desde el primer día disponible (ej. con 48 h de anticipación, desde pasado mañana). 0 = solo ese día.", diasDomicilio, setDiasDomicilio, 30)}
            </div>
          </>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}
        {saved && !error && <p className="text-sm text-admin-green-dark">Guardado.</p>}

        <Button type="submit" disabled={saving || loading} className="self-start">
          {saving ? "Guardando..." : "Guardar"}
        </Button>
      </form>
    </Card>
  );
}
