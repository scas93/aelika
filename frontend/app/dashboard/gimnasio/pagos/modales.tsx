"use client";

import { useState } from "react";
import { anularCompra, reembolsarPagoGimnasio, type AccionPago } from "@/lib/api";
import { dinero } from "../modelo";
import { Campo, ErrorBanner, mensajeDe } from "../ui";
import Button from "../../_components/Button";
import Modal from "../../_components/Modal";

export const BOTON_DE_ACCION: Record<Exclude<AccionPago, null>, string> = {
  REEMBOLSAR: "Reembolsar",
  ANULAR: "Anular paquete",
  REVISAR: "Revisar reembolso",
};

export interface PagoElegido {
  id: string;
  accion: Exclude<AccionPago, null>;
  paquete: string;
  socio: string;
  monto: string;
}

/**
 * Reembolso total de un pago con tarjeta (o, si el dinero ya salió por otro lado, anular su paquete). Lo usan Pagos y la ficha del
 * socio. Pide motivo y una confirmación explícita.
 */
export function ModalDeReembolso({ token, pago, onClose, onHecho }: { token: string; pago: PagoElegido; onClose: () => void; onHecho: (mensaje: string) => void }) {
  const [motivo, setMotivo] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revisar = pago.accion === "REVISAR";
  const anular = pago.accion === "ANULAR";
  const faltaMotivo = !revisar && !motivo.trim();
  const faltaConfirmar = !revisar && !acepta;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setIntento(true);
    if (faltaMotivo || faltaConfirmar || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await reembolsarPagoGimnasio(token, pago.id, revisar ? "Revisión" : motivo.trim());
      onHecho(r.mensaje);
    } catch (err) {
      setError(mensajeDe(err, "No se pudo reembolsar. El paquete no cambió."));
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={revisar ? "Revisar reembolso" : anular ? "Anular paquete" : "Reembolsar pago"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" form="forma-reembolso" variant={revisar ? "primary" : "danger"} disabled={enviando}>
            {enviando ? "Enviando…" : revisar ? "Revisar" : anular ? "Anular paquete" : `Reembolsar ${dinero(pago.monto)}`}
          </Button>
        </>
      }
    >
      <form id="forma-reembolso" onSubmit={enviar} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-admin-ink">
          {pago.paquete} de {pago.socio}.{" "}
          {revisar
            ? "Stripe todavía no confirma este reembolso. El paquete no cambia hasta que quede confirmado."
            : anular
              ? "El dinero ya se devolvió fuera de esta pantalla: aquí solo se anula el paquete y se cancelan sus reservaciones futuras. No se hace ningún reembolso."
              : `Se devuelven ${dinero(pago.monto)} a su tarjeta (reembolso total, aunque haya usado clases). El paquete se anula y se cancelan sus reservaciones futuras. No se puede revertir.`}
        </p>
        {!revisar && (
          <>
            <Campo etiqueta="Motivo" ayuda="El socio lo verá." error={intento && faltaMotivo ? "Escribe el motivo." : undefined}>
              <textarea className="admin-input min-h-20" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
            </Campo>
            <label className="flex items-start gap-2 text-sm text-admin-ink">
              <input type="checkbox" className="mt-0.5" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
              {anular ? "Confirmo que quiero anular el paquete." : `Confirmo el reembolso total de ${dinero(pago.monto)}.`}
            </label>
            {intento && faltaConfirmar && <p className="text-sm text-red-600">Marca la casilla para confirmar.</p>}
          </>
        )}
        <ErrorBanner texto={error} />
      </form>
    </Modal>
  );
}

/** Una compra en efectivo: el dinero se devuelve fuera de Aelika; aquí solo se marca anulada. */
export function ModalAnularEfectivo({ token, compraId, paquete, socio, onClose, onHecho }: { token: string; compraId: string; paquete: string; socio: string; onClose: () => void; onHecho: (mensaje: string) => void }) {
  const [motivo, setMotivo] = useState("");
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setIntento(true);
    if (!motivo.trim() || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await anularCompra(token, compraId, motivo.trim());
      onHecho("La compra quedó anulada.");
    } catch (err) {
      setError(mensajeDe(err, "No se pudo anular la compra"));
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Marcar como anulado"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" form="forma-anular" variant="danger" disabled={enviando}>
            Anular compra
          </Button>
        </>
      }
    >
      <form id="forma-anular" onSubmit={enviar} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-admin-ink">
          {paquete} de {socio}. El dinero se devuelve en efectivo por fuera del sistema. Sigue contando para el límite por persona y cancela las reservaciones futuras. No se puede revertir.
        </p>
        <Campo etiqueta="Motivo" error={intento && !motivo.trim() ? "Escribe el motivo." : undefined}>
          <textarea className="admin-input min-h-20" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
        </Campo>
        <ErrorBanner texto={error} />
      </form>
    </Modal>
  );
}
