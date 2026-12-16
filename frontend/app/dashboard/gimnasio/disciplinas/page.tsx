"use client";

import { useCallback, useState } from "react";
import { crearDisciplina, fetchDisciplinas, quitarDisciplina, renombrarDisciplina, type Disciplina } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { Campo, ErrorBanner, SoloRoles, TEXTO_SUAVE, mensajeDe, useCarga } from "../ui";
import Button from "../../_components/Button";
import Card from "../../_components/Card";
import Modal from "../../_components/Modal";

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
    <div className="flex flex-col gap-4">
      <p className={TEXTO_SUAVE}>Son las que eliges al crear una clase. Para quitar una, primero cambia sus clases a otra disciplina.</p>
      <ErrorBanner texto={error} />
      {datos && datos.length > 0 && (
        <Card padding={0} className="overflow-hidden">
          <ul className="divide-y divide-admin-border">
            {datos.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold text-admin-ink">{d.nombre}</span>
                  <span className={`block ${TEXTO_SUAVE}`}>
                    En {d.clases} {d.clases === 1 ? "clase" : "clases"} por venir
                  </span>
                </span>
                <Button variant="secondary" size="tabla" aria-label={`Editar ${d.nombre}`} onClick={() => setEditando(d)}>
                  Editar
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <form onSubmit={agregar} className="flex flex-col items-start gap-3">
          <h2 className="text-base font-bold text-admin-ink">Agregar</h2>
          <div className="w-full">
            <Campo etiqueta="Nueva disciplina" error={errorNueva ?? undefined}>
              <input className="admin-input" value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="Ej. TRX" maxLength={60} />
            </Campo>
          </div>
          <Button type="submit">Agregar disciplina</Button>
        </form>
      </Card>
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
    </div>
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
    <Modal
      open
      title="Editar disciplina"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={() => ejecutar(() => quitarDisciplina(token, disciplina.id))}>
            Quitar
          </Button>
          <Button disabled={!nombre.trim()} onClick={() => ejecutar(() => renombrarDisciplina(token, disciplina.id, nombre.trim()))}>
            Guardar cambios
          </Button>
        </>
      }
    >
      <Campo etiqueta="Nombre">
        <input className="admin-input" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} />
      </Campo>
      <ErrorBanner texto={error} />
    </Modal>
  );
}
