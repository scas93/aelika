"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { anularCompra, deshacerCompra, fetchSocio, type CompraPaqueteVista, type DetalleSocio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_COMPRA, ESTADO_SOCIO, clasesTexto, dinero, fechaConAnio, telefonoBonito } from "../../modelo";
import { Campo, ENLACE, ErrorBanner, TEXTO_SUAVE, mensajeDe, useCarga } from "../../ui";
import Badge from "../../../_components/Badge";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";
import Modal from "../../../_components/Modal";
import FormaSocio from "../forma-socio";
import RegistrarCompra from "../registrar-compra";

type Cierre = { compra: CompraPaqueteVista; accion: "deshacer" | "anular" };

/**
 * Detalle de un socio: paquete activo, el que está en cola y el historial de compras. Corregir, Deshacer y Anular son solo de
 * Gerente y Dueño (la API también los rechaza al Operador). No hay reservaciones ni «Reservar clase»: son de la etapa siguiente.
 */
export default function SocioPage() {
  const { id } = useParams<{ id: string }>();
  const { token, user } = useSession();
  const puedeGestionar = user.rol === "GERENTE" || user.rol === "DUENO";
  const { datos, error, cargar } = useCarga(useCallback(() => fetchSocio(token, id), [token, id]));
  const [panel, setPanel] = useState<"corregir" | "compra" | null>(null);
  const [cierre, setCierre] = useState<Cierre | null>(null);

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  const estado = ESTADO_SOCIO[datos.estado];
  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/gimnasio/socios" className={ENLACE}>
        ← Socios
      </Link>
      <Card className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-extrabold text-admin-ink">{datos.nombre}</h2>
          <p className={TEXTO_SUAVE}>{telefonoBonito(datos.telefono)}</p>
          <div className="mt-2">
            <Badge variant={estado.variante}>{estado.texto}</Badge>
          </div>
        </div>
        <div className="flex gap-2">
          {puedeGestionar && (
            <Button variant="secondary" size="barra" onClick={() => setPanel("corregir")}>
              Corregir datos
            </Button>
          )}
          <Button size="barra" onClick={() => setPanel("compra")}>
            Registrar compra
          </Button>
        </div>
      </Card>

      <Seccion titulo="Paquete activo">
        {datos.activa ? <Compra c={datos.activa} /> : <p className={TEXTO_SUAVE}>No tiene un paquete activo.</p>}
      </Seccion>
      {datos.enCola && (
        <Seccion titulo="En cola">
          <Compra c={datos.enCola} />
        </Seccion>
      )}

      <Seccion titulo="Historial de compras">
        {datos.compras.length === 0 ? (
          <p className={TEXTO_SUAVE}>Todavía no tiene compras.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-admin-border">
            {datos.compras.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <Compra c={c} conBotones={puedeGestionar ? (a) => setCierre({ compra: c, accion: a }) : undefined} />
              </li>
            ))}
          </ul>
        )}
      </Seccion>

      {panel === "corregir" && (
        <FormaSocio
          socio={datos}
          token={token}
          onClose={() => setPanel(null)}
          onGuardado={() => {
            setPanel(null);
            void cargar();
          }}
        />
      )}
      {panel === "compra" && <RegistrarCompra socioInicial={datos} onClose={() => setPanel(null)} onRegistrada={() => void cargar()} />}
      {cierre && (
        <MotivoCierre
          cierre={cierre}
          socio={datos}
          onClose={() => setCierre(null)}
          onHecho={() => {
            setCierre(null);
            void cargar();
          }}
          token={token}
        />
      )}
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-base font-bold text-admin-ink">{titulo}</h3>
      <Card padding={16}>{children}</Card>
    </section>
  );
}

/** Una compra: paquete, saldo, vigencia y quién la confirmó. «Deshacer» solo si no se usó; «Anular» solo en las confirmadas. */
function Compra({ c, conBotones }: { c: CompraPaqueteVista; conBotones?: (a: "deshacer" | "anular") => void }) {
  const estado = ESTADO_COMPRA[c.estado];
  const abierta = c.estado === "CONFIRMADA" || c.estado === "EN_COLA" || c.estado === "VENCIDA";
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-admin-ink">{c.paquete}</span>
          <Badge variant={estado.variante}>{estado.texto}</Badge>
        </span>
        <span className="font-semibold text-admin-ink">{dinero(c.precio)}</span>
      </div>
      <p className={TEXTO_SUAVE}>
        {c.clasesTotales === null ? "Clases ilimitadas" : `Clases: ${c.clasesUsadas} usadas de ${c.clasesTotales} (${clasesTexto(c.clasesRestantes)} restantes)`}
      </p>
      <p className={TEXTO_SUAVE}>
        {c.estado === "EN_COLA"
          ? `Empieza como máximo el ${fechaConAnio(c.empiezaComoMaximoEl!)} o antes si se agotan las clases del paquete activo.`
          : c.inicioDia && c.finDia
            ? `Del ${fechaConAnio(c.inicioDia)} al ${fechaConAnio(c.finDia)}`
            : null}
      </p>
      <p className={TEXTO_SUAVE}>
        Confirmada el {fechaConAnio(c.confirmadaEl)} a las {c.confirmadaHora}
        {c.confirmadaPor ? ` por ${c.confirmadaPor}` : ""}.
      </p>
      {c.cierre && (
        <p className={TEXTO_SUAVE}>
          {c.estado === "DESHECHA" ? "Deshecha" : "Anulada"} el {fechaConAnio(c.cierre.fecha)}
          {c.cierre.por ? ` por ${c.cierre.por}` : ""}. Motivo: {c.cierre.motivo}
        </p>
      )}
      {conBotones && abierta && (
        <div className="flex flex-wrap gap-2 pt-1">
          {c.clasesUsadas === 0 && (
            <Button variant="secondary" size="tabla" onClick={() => conBotones("deshacer")}>
              Deshacer
            </Button>
          )}
          <Button variant="danger" size="tabla" onClick={() => conBotones("anular")}>
            Anular por reembolso
          </Button>
        </div>
      )}
    </div>
  );
}

function MotivoCierre({ cierre, socio, token, onClose, onHecho }: { cierre: Cierre; socio: DetalleSocio; token: string; onClose: () => void; onHecho: () => void }) {
  const deshacer = cierre.accion === "deshacer";
  const [motivo, setMotivo] = useState("");
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const falta = intento && !motivo.trim();

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    setIntento(true);
    if (!motivo.trim() || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await (deshacer ? deshacerCompra : anularCompra)(token, cierre.compra.id, motivo.trim());
      onHecho();
    } catch (err) {
      setError(mensajeDe(err, deshacer ? "No se pudo deshacer la compra" : "No se pudo anular la compra"));
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={deshacer ? "Deshacer compra" : "Anular por reembolso"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" form="forma-cierre" variant={deshacer ? "primary" : "danger"} disabled={enviando}>
            {deshacer ? "Deshacer compra" : "Anular compra"}
          </Button>
        </>
      }
    >
      <form id="forma-cierre" onSubmit={confirmar} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-admin-ink">
          {cierre.compra.paquete} de {socio.nombre}.{" "}
          {deshacer
            ? "Se corrige un error de captura: deja de contar para el límite por persona. Solo se puede si no se ha usado."
            : "El dinero se devuelve en efectivo por fuera del sistema. Sigue contando para el límite por persona y cancela las reservaciones futuras."}{" "}
          No se puede revertir.
        </p>
        <Campo etiqueta="Motivo" error={falta ? "Escribe el motivo." : undefined}>
          <textarea className="admin-input min-h-20" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
        </Campo>
        <ErrorBanner texto={error} />
      </form>
    </Modal>
  );
}
