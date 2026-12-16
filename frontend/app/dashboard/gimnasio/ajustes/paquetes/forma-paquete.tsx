"use client";

import { useState } from "react";
import type { PaqueteGimnasio, PaqueteGimnasioPayload } from "@/lib/api";
import { Campo, ErrorBanner, Interruptor, Nota, Opcion, mensajeDe } from "../../ui";
import Button from "../../../_components/Button";
import SidePanel from "../../../_components/SidePanel";

const entero = (t: string) => (/^\d+$/.test(t.trim()) && Number(t) > 0 ? Number(t) : null);

/** Errores de la forma con los mensajes de las pantallas. La API valida lo mismo. */
export function erroresDePaquete(v: {
  nombre: string;
  clases: string;
  ilimitadas: boolean;
  precio: string;
  tarjeta: boolean;
  efectivo: boolean;
  limite: string;
}) {
  const errores: Partial<Record<"nombre" | "clases" | "precio" | "metodos" | "limite", string>> = {};
  if (!v.nombre.trim()) errores.nombre = "Escribe el nombre del paquete.";
  if (!v.ilimitadas && entero(v.clases) === null) errores.clases = "Escribe cuántas clases incluye. Debe ser mayor que 0.";
  const precio = Number(v.precio);
  if (!/^\d+(\.\d{1,2})?$/.test(v.precio.trim()) || precio < 10) errores.precio = "El precio mínimo es $10.00. Escribe un monto de $10.00 o más.";
  if (!v.tarjeta && !v.efectivo) errores.metodos = "Elige al menos un método de pago.";
  if (v.limite.trim() && entero(v.limite) === null) errores.limite = "Escribe un número mayor que 0, o déjalo vacío.";
  return errores;
}

export default function FormaPaquete({
  paquete,
  hayPrueba,
  onClose,
  onGuardar,
}: {
  paquete: PaqueteGimnasio | null;
  hayPrueba: boolean;
  onClose: () => void;
  onGuardar: (p: PaqueteGimnasioPayload) => Promise<void>;
}) {
  const [nombre, setNombre] = useState(paquete?.nombre ?? "");
  const [clases, setClases] = useState(paquete?.clases ? String(paquete.clases) : "");
  const [ilimitadas, setIlimitadas] = useState(!!paquete && paquete.clases === null);
  const [precio, setPrecio] = useState(paquete?.precio ?? "");
  const [tarjeta, setTarjeta] = useState(paquete?.aceptaTarjeta ?? true);
  const [efectivo, setEfectivo] = useState(paquete?.aceptaEfectivo ?? true);
  const [limite, setLimite] = useState(paquete?.limitePorPersona ? String(paquete.limitePorPersona) : "");
  const [visible, setVisible] = useState(paquete?.visible ?? true);
  const [masElegido, setMasElegido] = useState(paquete?.masElegido ?? false);
  const [prueba, setPrueba] = useState(paquete?.esPrueba ?? false);
  const [intento, setIntento] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La clase de prueba fija sus tres condiciones: 1 clase, solo tarjeta y una por persona.
  const v = prueba
    ? { nombre, clases: "1", ilimitadas: false, precio, tarjeta: true, efectivo: false, limite: "1" }
    : { nombre, clases, ilimitadas, precio, tarjeta, efectivo, limite };
  const errores = intento ? erroresDePaquete(v) : {};

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setIntento(true);
    if (Object.keys(erroresDePaquete(v)).length) return;
    setGuardando(true);
    setError(null);
    try {
      await onGuardar({
        nombre: nombre.trim(),
        clases: v.ilimitadas ? null : Number(v.clases),
        precio: Number(v.precio),
        aceptaTarjeta: v.tarjeta,
        aceptaEfectivo: v.efectivo,
        limitePorPersona: v.limite.trim() ? Number(v.limite) : null,
        visible,
        masElegido,
        esPrueba: prueba,
      });
    } catch (err) {
      setError(mensajeDe(err, "No se pudo guardar el paquete"));
      setGuardando(false);
    }
  }

  return (
    <SidePanel
      open
      title={paquete ? "Editar paquete" : "Nuevo paquete"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="forma-paquete" disabled={guardando}>
            Guardar paquete
          </Button>
        </>
      }
    >
      <form id="forma-paquete" onSubmit={guardar} noValidate className="flex flex-col gap-4">
        {!paquete && !hayPrueba && (
          <Interruptor etiqueta="Clase de prueba" ayuda="1 clase, solo con tarjeta y una por persona." activo={prueba} onCambio={setPrueba} />
        )}
        {prueba && <Nota titulo="Clase de prueba">Siempre es 1 clase, se paga solo con tarjeta y es una por persona. El precio es obligatorio.</Nota>}
        <Campo etiqueta="Nombre" error={errores.nombre}>
          <input className="admin-input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Paquete 20 clases" maxLength={80} />
        </Campo>
        <div className="grid grid-cols-2 items-start gap-3 max-md:grid-cols-1">
          <Campo etiqueta="Número de clases" error={errores.clases}>
            <input className="admin-input min-w-0" value={v.ilimitadas ? "" : v.clases} disabled={prueba || ilimitadas} onChange={(e) => setClases(e.target.value)} inputMode="numeric" placeholder="20" />
          </Campo>
          <Campo etiqueta="Precio" ayuda="Mínimo $10.00." error={errores.precio}>
            <span className="flex items-center gap-2">
              <span className="text-admin-ink-soft">$</span>
              <input className="admin-input w-full min-w-0" value={precio} onChange={(e) => setPrecio(e.target.value)} inputMode="decimal" placeholder="0.00" />
            </span>
          </Campo>
        </div>
        {!prueba && (
          <Opcion type="checkbox" checked={ilimitadas} onChange={(e) => setIlimitadas(e.target.checked)} etiqueta="Clases ilimitadas" ayuda="Se ignora el número de clases." />
        )}
        <span className="text-sm font-semibold text-admin-ink">Métodos de pago</span>
        <Opcion type="checkbox" checked={v.tarjeta} disabled={prueba} onChange={(e) => setTarjeta(e.target.checked)} etiqueta="Tarjeta" ayuda="Se cobra en la tienda" />
        <Opcion type="checkbox" checked={v.efectivo} disabled={prueba} onChange={(e) => setEfectivo(e.target.checked)} etiqueta="Efectivo" ayuda="Lo registra recepción" />
        {errores.metodos && <span className="text-sm text-red-600">{errores.metodos}</span>}
        <Campo etiqueta="Límite por persona" opcional ayuda="Cuántas veces puede comprarlo una persona. Vacío es sin límite." error={errores.limite}>
          <input className="admin-input" value={v.limite} disabled={prueba} onChange={(e) => setLimite(e.target.value)} inputMode="numeric" placeholder="Sin límite" />
        </Campo>
        <Interruptor etiqueta="Visible en la tienda" activo={visible} onCambio={setVisible} />
        <Interruptor etiqueta="Más elegido" ayuda="Solo un paquete puede llevar la marca." activo={masElegido} onCambio={setMasElegido} />
        <Nota titulo="Vigencia fija de 30 días">Todos los paquetes duran 30 días desde que se activan y no se renuevan solos.</Nota>
        <ErrorBanner texto={error} />
      </form>
    </SidePanel>
  );
}
