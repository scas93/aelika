"use client";

import { useState } from "react";
import { corregirSocio, crearSocio, type SocioGimnasio } from "@/lib/api";
import { MSG_TELEFONO, telefonoBonito, telefonoGimnasio } from "../modelo";
import { Campo, ErrorBanner, Nota, mensajeDe } from "../ui";
import Button from "../../_components/Button";
import SidePanel from "../../_components/SidePanel";

/** Errores de nombre y teléfono, con los mensajes de la API. */
export function erroresDeSocio(nombre: string, telefono: string) {
  const errores: Partial<Record<"nombre" | "telefono", string>> = {};
  if (!nombre.trim()) errores.nombre = "Escribe el nombre del socio.";
  if (!telefonoGimnasio(telefono)) errores.telefono = MSG_TELEFONO;
  return errores;
}

/**
 * Alta de un socio (un solo campo «Nombre» y el teléfono; antes de guardar se muestran ambos para confirmar) o corrección de
 * uno existente (Gerente y Dueño; la API lo exige).
 */
export default function FormaSocio({
  socio,
  token,
  onClose,
  onGuardado,
}: {
  /** Presente = corregir; null = alta. */
  socio: SocioGimnasio | null;
  token: string;
  onClose: () => void;
  onGuardado: (s: SocioGimnasio) => void;
}) {
  const [nombre, setNombre] = useState(socio?.nombre ?? "");
  const [telefono, setTelefono] = useState(socio ? telefonoBonito(socio.telefono) : "");
  const [intento, setIntento] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errores = intento ? erroresDeSocio(nombre, telefono) : {};
  const diez = telefonoGimnasio(telefono);

  function revisar(e: React.FormEvent) {
    e.preventDefault();
    setIntento(true);
    if (Object.keys(erroresDeSocio(nombre, telefono)).length) return;
    setError(null);
    setConfirmando(true);
  }

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      const datos = { nombre: nombre.trim(), telefono: diez! };
      onGuardado(socio ? await corregirSocio(token, socio.id, datos) : await crearSocio(token, datos));
    } catch (err) {
      setError(mensajeDe(err, "No se pudo guardar el socio"));
      setGuardando(false);
    }
  }

  return (
    <SidePanel
      open
      title={socio ? "Corregir socio" : "Nuevo socio"}
      onClose={onClose}
      footer={
        confirmando ? (
          <>
            <Button variant="secondary" onClick={() => setConfirmando(false)} disabled={guardando}>
              Volver
            </Button>
            <Button onClick={guardar} disabled={guardando}>
              {socio ? "Guardar cambios" : "Confirmar y guardar"}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" form="forma-socio">
              {socio ? "Revisar cambios" : "Continuar"}
            </Button>
          </>
        )
      }
    >
      {confirmando ? (
        <div className="flex flex-col gap-4">
          <Nota titulo={socio ? "Confirma los cambios" : "Confirma los datos"}>Revisa que el nombre y el teléfono estén bien antes de guardar.</Nota>
          <dl className="flex flex-col gap-2 text-sm">
            <div>
              <dt className="text-admin-ink-soft">Nombre</dt>
              <dd className="font-semibold text-admin-ink">{nombre.trim()}</dd>
            </div>
            <div>
              <dt className="text-admin-ink-soft">Teléfono</dt>
              <dd className="font-semibold text-admin-ink">{telefonoBonito(diez!)}</dd>
            </div>
          </dl>
          <ErrorBanner texto={error} />
        </div>
      ) : (
        <form id="forma-socio" onSubmit={revisar} noValidate className="flex flex-col gap-4">
          <Campo etiqueta="Nombre" error={errores.nombre}>
            <input className="admin-input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre completo" maxLength={120} autoFocus />
          </Campo>
          <Campo etiqueta="Teléfono" ayuda="10 dígitos. Puedes escribir +52 al inicio." error={errores.telefono}>
            <input className="admin-input" value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" placeholder="55 1234 5678" />
          </Campo>
          <ErrorBanner texto={error} />
        </form>
      )}
    </SidePanel>
  );
}
