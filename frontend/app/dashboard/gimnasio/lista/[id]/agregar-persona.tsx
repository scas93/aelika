"use client";

import { useEffect, useState } from "react";
import { agregarALista, fetchSocios, type SocioEnLista } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { clasesTexto, telefonoBonito } from "../../modelo";
import { Campo, ErrorBanner, Nota, TEXTO_SUAVE, mensajeDe } from "../../ui";
import Button from "../../../_components/Button";
import SidePanel from "../../../_components/SidePanel";

/**
 * Agregar a la lista a quien llegó sin reservar. Descuenta una clase del paquete válido el día de la clase; si no tiene saldo o la
 * clase está llena, la API lo rechaza con el motivo y aquí se muestra tal cual. Ningún botón de la búsqueda envía un formulario.
 */
export default function AgregarPersona({
  claseId,
  onClose,
  onAgregada,
  onRegistrarCompra,
}: {
  claseId: string;
  onClose: () => void;
  onAgregada: () => void;
  onRegistrarCompra: () => void;
}) {
  const { token } = useSession();
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<SocioEnLista[] | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);

  useEffect(() => {
    if (!busqueda.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sin texto no hay resultados que mostrar
      setResultados(null);
      return;
    }
    const t = setTimeout(() => {
      fetchSocios(token, { q: busqueda })
        .then((r) => setResultados(r.socios))
        .catch(() => setResultados([]));
    }, 250);
    return () => clearTimeout(t);
  }, [busqueda, token]);

  async function agregar(s: SocioEnLista) {
    if (enviando) return;
    setEnviando(s.id);
    setError(null);
    setHecha(null);
    try {
      await agregarALista(token, claseId, s.id);
      setHecha(`${s.nombre} quedó en la lista. Se le descontó una clase.`);
      onAgregada();
    } catch (err) {
      setError(mensajeDe(err, "No se pudo agregar a la persona"));
    } finally {
      setEnviando(null);
    }
  }

  const saldo = (s: SocioEnLista) => (s.paquete ? `${s.paquete.nombre} · ${s.paquete.ilimitado ? "Ilimitado" : clasesTexto(s.paquete.clasesRestantes)}` : "Sin paquete");

  return (
    <SidePanel open title="Agregar persona" onClose={onClose} footer={<Button onClick={onClose}>{hecha ? "Listo" : "Cerrar"}</Button>}>
      <div className="flex flex-col gap-4">
        <Campo etiqueta="Buscar persona">
          <input className="admin-input" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Busca por nombre o teléfono" />
        </Campo>
        {resultados && (
          <ul className="flex flex-col gap-2">
            {resultados.length === 0 && <li className={TEXTO_SUAVE}>No hay personas con esa búsqueda.</li>}
            {resultados.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 rounded-[var(--radius-admin-control)] border border-admin-border px-3 py-2">
                <span className="min-w-0 text-sm">
                  <span className="block font-semibold text-admin-ink">{s.nombre}</span>
                  <span className={`block ${TEXTO_SUAVE}`}>{telefonoBonito(s.telefono)}</span>
                  <span className={`block ${TEXTO_SUAVE}`}>{saldo(s)}</span>
                </span>
                <Button type="button" size="tabla" disabled={enviando !== null} aria-label={`Agregar a ${s.nombre}`} onClick={() => void agregar(s)}>
                  Agregar
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Nota titulo="Se descuenta una clase">
          Para alguien que llegó sin reservar. Solo se puede agregar a quien tenga un paquete activo con saldo.
        </Nota>
        <button type="button" className="self-start text-sm font-semibold text-admin-accent-dark underline-offset-2 hover:underline" onClick={onRegistrarCompra}>
          Registrar compra
        </button>
        {hecha && <Nota titulo="Persona agregada">{hecha}</Nota>}
        <ErrorBanner texto={error} />
      </div>
    </SidePanel>
  );
}
