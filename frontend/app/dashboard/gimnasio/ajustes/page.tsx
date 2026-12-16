"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { fetchAjustesGimnasio, guardarAjustesGimnasio, type AjustesGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { Campo, ErrorBanner, SoloRoles, mensajeDe, useCarga } from "../ui";

const HORAS = [1, 2, 4, 6, 12, 24, 48];
const COLORES = [
  { valor: "AZUL", texto: "Azul", css: "var(--brand-blue)" },
  { valor: "VIOLETA", texto: "Violeta", css: "var(--brand-violet)" },
  { valor: "ROSA", texto: "Rosa", css: "var(--brand-pink)" },
  { valor: "TINTA", texto: "Tinta", css: "var(--ink)" },
] as const;

export default function AjustesGimnasioPage() {
  return (
    <SoloRoles roles={["DUENO"]}>
      <Ajustes />
    </SoloRoles>
  );
}

function Ajustes() {
  const { token } = useSession();
  const { datos, error } = useCarga(useCallback(() => fetchAjustesGimnasio(token), [token]));
  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className="gym-sub">Cargando...</p>;
  return <Forma inicial={datos} token={token} />;
}

function Forma({ inicial, token }: { inicial: AjustesGimnasio; token: string }) {
  const [v, setV] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const cambiar = (parte: Partial<AjustesGimnasio>) => {
    setV((x) => ({ ...x, ...parte }));
    setAviso(null);
  };
  const horas = `${v.horasCancelacion} ${v.horasCancelacion === 1 ? "hora" : "horas"}`;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    try {
      setV(await guardarAjustesGimnasio(token, { ...v, nombre: v.nombre.trim() }));
      setAviso({ ok: true, texto: "Cambios guardados." });
    } catch (err) {
      setAviso({ ok: false, texto: mensajeDe(err, "No se pudieron guardar los cambios") });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={guardar} style={{ display: "contents" }} noValidate>
      <section className="gym-panel">
        <h2>Gimnasio</h2>
        <Campo etiqueta="Nombre">
          <input value={v.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} maxLength={120} />
        </Campo>
      </section>
      <section className="gym-panel">
        <h2>Marca</h2>
        <p className="gym-sub">Es el color que ven tus socios en la tienda.</p>
        <div className="gym-colores" role="group" aria-label="Color de tu tienda">
          {COLORES.map((c) => (
            <button key={c.valor} type="button" className="gym-color" aria-pressed={v.colorMarca === c.valor} onClick={() => cambiar({ colorMarca: c.valor })}>
              <i style={{ background: c.css }} />
              {c.texto}
            </button>
          ))}
        </div>
      </section>
      <section className="gym-panel">
        <h2>Cancelaciones</h2>
        <p className="gym-sub">Horas de anticipación para cancelar</p>
        <div className="gym-chips" role="group" aria-label="Horas de anticipación para cancelar">
          {HORAS.map((h) => (
            <button key={h} type="button" className="gym-chip" aria-pressed={v.horasCancelacion === h} onClick={() => cambiar({ horasCancelacion: h })}>
              {h}
            </button>
          ))}
        </div>
        <p className="gym-banner">
          <b>Con {horas} o más se devuelve la clase</b>
          <span>
            Quien cancele con {horas} o más antes de su clase recupera la clase en su paquete. Con menos tiempo, la pierde. Se aplicará
            cuando existan las reservaciones.
          </span>
        </p>
      </section>
      {aviso && <p className={`gym-banner ${aviso.ok ? "gym-banner--ok" : "gym-banner--error"}`} role="status">{aviso.texto}</p>}
      <div>
        <button type="submit" className="gym-btn" disabled={guardando || v.nombre.trim().length < 2}>
          Guardar cambios
        </button>
      </div>
      <section className="gym-panel">
        <h2>Disciplinas</h2>
        <p className="gym-sub">Las que eliges al crear una clase.</p>
        <Link className="gym-link" href="/dashboard/gimnasio/disciplinas">
          Administrar disciplinas
        </Link>
      </section>
    </form>
  );
}
