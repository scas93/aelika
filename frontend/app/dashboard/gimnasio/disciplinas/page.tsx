"use client";

import { useCallback, useState } from "react";
import { crearDisciplina, fetchDisciplinas, quitarDisciplina, renombrarDisciplina, type Disciplina } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { Campo, Dialogo, ErrorBanner, SoloRoles, mensajeDe, useCarga } from "../ui";

export default function DisciplinasPage() {
  return (
    <SoloRoles roles={["GERENTE", "DUENO"]}>
      <Disciplinas />
    </SoloRoles>
  );
}

function Disciplinas() {
  const { token } = useSession();
  const { datos, error, cargar } = useCarga(useCallback(() => fetchDisciplinas(token), [token]));
  const [nueva, setNueva] = useState("");
  const [errorNueva, setErrorNueva] = useState<string | null>(null);
  const [editando, setEditando] = useState<Disciplina | null>(null);

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    if (!nueva.trim()) return setErrorNueva("Escribe el nombre de la disciplina.");
    try {
      await crearDisciplina(token, nueva.trim());
      setNueva("");
      setErrorNueva(null);
      await cargar();
    } catch (err) {
      setErrorNueva(mensajeDe(err, "No se pudo agregar"));
    }
  }

  return (
    <>
      <p className="gym-sub">Son las que eliges al crear una clase. Para quitar una, primero cambia sus clases a otra disciplina.</p>
      <ErrorBanner texto={error} />
      {datos && datos.length > 0 && (
        <ul className="gym-lista">
          {datos.map((d) => (
            <li key={d.id}>
              <span>
                <b>{d.nombre}</b>
                <small>
                  En {d.clases} {d.clases === 1 ? "clase" : "clases"} por venir
                </small>
              </span>
              <button type="button" className="gym-btn gym-btn--sec gym-btn--sm" aria-label={`Editar ${d.nombre}`} onClick={() => setEditando(d)}>
                Editar
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={agregar} className="gym-panel">
        <h2>Agregar</h2>
        <Campo etiqueta="Nueva disciplina" error={errorNueva ?? undefined}>
          <input value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="Ej. TRX" maxLength={60} />
        </Campo>
        <button type="submit" className="gym-btn">
          Agregar disciplina
        </button>
      </form>
      {editando && (
        <Editar
          disciplina={editando}
          token={token}
          onClose={() => setEditando(null)}
          onListo={async () => {
            setEditando(null);
            await cargar();
          }}
        />
      )}
    </>
  );
}

function Editar({ disciplina, token, onClose, onListo }: { disciplina: Disciplina; token: string; onClose: () => void; onListo: () => Promise<void> }) {
  const [nombre, setNombre] = useState(disciplina.nombre);
  const [error, setError] = useState<string | null>(null);
  const ejecutar = async (accion: () => Promise<unknown>) => {
    try {
      await accion();
      await onListo();
    } catch (err) {
      setError(mensajeDe(err, "No se pudo guardar"));
    }
  };
  return (
    <Dialogo
      titulo="Editar disciplina"
      onClose={onClose}
      pie={
        <>
          <button type="button" className="gym-btn gym-btn--sec" onClick={() => ejecutar(() => quitarDisciplina(token, disciplina.id))}>
            Quitar
          </button>
          <button type="button" className="gym-btn" disabled={!nombre.trim()} onClick={() => ejecutar(() => renombrarDisciplina(token, disciplina.id, nombre.trim()))}>
            Guardar cambios
          </button>
        </>
      }
    >
      <Campo etiqueta="Nombre">
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} />
      </Campo>
      <ErrorBanner texto={error} />
    </Dialogo>
  );
}
