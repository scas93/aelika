"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { anularCompra, cancelarReservacion, deshacerCompra, fetchSocio, type CompraPaqueteVista, type DetalleSocio, type ReservacionDeSocio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_COMPRA, ESTADO_RESERVACION, ESTADO_SOCIO, dinero, diaCorto, diaYMes, fechaConAnio, fechaLarga, restantesTexto, telefonoBonito, tiempoRestante } from "../../modelo";
import { Campo, ENLACE, ErrorBanner, Opcion, TEXTO_SUAVE, mensajeDe, useCarga } from "../../ui";
import Badge from "../../../_components/Badge";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";
import Modal from "../../../_components/Modal";
import Table from "../../../_components/Table";
import FormaSocio from "../forma-socio";
import RegistrarCompra from "../registrar-compra";
import ReservarClase from "../reservar-clase";
import { ESTADO_PAGO } from "../../pagos/estados";
import { BOTON_DE_ACCION, ModalDeReembolso } from "../../pagos/modales";

type Cierre = { compra: CompraPaqueteVista; accion: "deshacer" | "anular" };

/**
 * Detalle de un socio: paquete activo, el que está en cola, sus reservaciones y el historial de compras. Corregir, Deshacer y Anular
 * son solo de Gerente y Dueño (la API también los rechaza al Operador). Reservar y cancelar una reservación son de los 3 roles;
 * devolver una clase cancelada tarde, solo de Gerente y Dueño.
 */
export default function SocioPage() {
  const { id } = useParams<{ id: string }>();
  const { token, user } = useSession();
  const puedeGestionar = user.rol === "GERENTE" || user.rol === "DUENO";
  const { datos, error, cargar } = useCarga(useCallback(() => fetchSocio(token, id), [token, id]));
  const [panel, setPanel] = useState<"corregir" | "compra" | "reservar" | null>(null);
  const [cancelando, setCancelando] = useState<ReservacionDeSocio | null>(null);
  const [cierre, setCierre] = useState<Cierre | null>(null);
  const [reembolsando, setReembolsando] = useState<CompraPaqueteVista | null>(null);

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
          <Button variant="secondary" size="barra" onClick={() => setPanel("reservar")}>
            Reservar clase
          </Button>
          <Button size="barra" onClick={() => setPanel("compra")}>
            Registrar compra
          </Button>
        </div>
      </Card>

      <Seccion titulo="Paquete activo">
        {datos.activa ? <Compra c={datos.activa} onReembolsar={puedeGestionar ? () => setReembolsando(datos.activa) : undefined} /> : <p className={TEXTO_SUAVE}>No tiene un paquete activo.</p>}
      </Seccion>
      {datos.enCola && (
        <Seccion titulo="En cola">
          <Compra c={datos.enCola} onReembolsar={puedeGestionar ? () => setReembolsando(datos.enCola) : undefined} />
        </Seccion>
      )}

      <Seccion titulo="Reservaciones">
        {datos.reservaciones.length === 0 ? (
          <p className={TEXTO_SUAVE}>Todavía no tiene reservaciones.</p>
        ) : (
          <Table
            data={datos.reservaciones}
            rowKey={(r) => r.id}
            columns={[
              {
                key: "clase",
                header: "Clase",
                movil: true,
                render: (r) => (
                  <>
                    <span className="block font-semibold">{r.disciplina}</span>
                    <span className={`block ${TEXTO_SUAVE}`}>
                      {diaCorto(r.fecha)} {diaYMes(r.fecha)} · {r.hora}
                    </span>
                    <span className={`block ${TEXTO_SUAVE}`}>
                      Instructor {r.instructor} · {r.paquete}
                    </span>
                  </>
                ),
              },
              {
                key: "estado",
                header: "Estado",
                movil: true,
                render: (r) => (
                  <>
                    <Badge variant={ESTADO_RESERVACION[r.estado].variante}>{ESTADO_RESERVACION[r.estado].texto}</Badge>
                    {r.estado === "ACTIVA" && r.cancelacionLibre && <span className={`block ${TEXTO_SUAVE}`}>Cancelación libre: cambió el horario</span>}
                    {r.marcada && <span className={`block ${TEXTO_SUAVE}`}>Ya tiene asistencia marcada: no se puede cancelar. Quita la marca en la lista de la clase.</span>}
                  </>
                ),
              },
              {
                key: "accion",
                header: "",
                compact: true,
                movil: true,
                align: "right",
                render: (r) =>
                  r.puedeCancelar && (
                    <Button variant="secondary" size="tabla" aria-label={`Cancelar reservación de ${r.disciplina} de las ${r.hora}`} onClick={() => setCancelando(r)}>
                      Cancelar
                    </Button>
                  ),
              },
            ]}
          />
        )}
      </Seccion>

      <Seccion titulo="Historial de compras">
        {datos.compras.length === 0 ? (
          <p className={TEXTO_SUAVE}>Todavía no tiene compras.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-admin-border">
            {datos.compras.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <Compra c={c} conBotones={puedeGestionar ? (a) => setCierre({ compra: c, accion: a }) : undefined} onReembolsar={puedeGestionar ? () => setReembolsando(c) : undefined} />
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
      {panel === "reservar" && <ReservarClase socioInicial={datos} onClose={() => setPanel(null)} onReservada={() => void cargar()} />}
      {cancelando && (
        <CancelarReservacion
          reservacion={cancelando}
          socio={datos}
          token={token}
          puedeDevolver={puedeGestionar}
          onClose={() => setCancelando(null)}
          onHecho={() => {
            setCancelando(null);
            void cargar();
          }}
        />
      )}
      {panel === "compra" && <RegistrarCompra socioInicial={datos} onClose={() => setPanel(null)} onRegistrada={() => void cargar()} />}
      {reembolsando?.pago?.accion && (
        <ModalDeReembolso
          token={token}
          pago={{ id: reembolsando.pago.id, accion: reembolsando.pago.accion, paquete: reembolsando.paquete, socio: datos.nombre, monto: reembolsando.precio }}
          onClose={() => {
            setReembolsando(null);
            void cargar();
          }}
          onHecho={() => {
            setReembolsando(null);
            void cargar();
          }}
        />
      )}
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
function Compra({ c, conBotones, onReembolsar }: { c: CompraPaqueteVista; conBotones?: (a: "deshacer" | "anular") => void; onReembolsar?: () => void }) {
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
        {c.clasesTotales === null ? "Clases ilimitadas" : `Clases: ${c.clasesUsadas} ${c.clasesUsadas === 1 ? "usada" : "usadas"} de ${c.clasesTotales} (${restantesTexto(c.clasesRestantes)})`}
      </p>
      <p className={TEXTO_SUAVE}>
        {c.estado === "EN_COLA"
          ? `Empieza como máximo el ${fechaConAnio(c.empiezaComoMaximoEl!)} o antes si se agotan las clases del paquete activo.`
          : c.inicioDia && c.finDia
            ? `Del ${fechaConAnio(c.inicioDia)} al ${fechaConAnio(c.finDia)}`
            : null}
        {c.vigenciaExtendidaHasta && " Vigencia ampliada por clases que el gimnasio canceló."}
      </p>
      <p className={TEXTO_SUAVE}>
        {c.origen === "EN_LINEA" ? "Pagada en línea con tarjeta" : "Confirmada"} el {fechaConAnio(c.confirmadaEl)} a las {c.confirmadaHora}
        {c.origen === "EN_LINEA" ? "." : c.confirmadaPor ? ` por ${c.confirmadaPor}` : "."}
      </p>
      {c.cierre && (
        <p className={TEXTO_SUAVE}>
          {c.estado === "DESHECHA" ? "Deshecha" : "Anulada"} el {fechaConAnio(c.cierre.fecha)}
          {c.cierre.por ? ` por ${c.cierre.por}` : ""}. Motivo: {c.cierre.motivo}
        </p>
      )}
      {c.pago && c.pago.estado !== "PAGADO" && (
        <p className={TEXTO_SUAVE}>Pago con tarjeta: {ESTADO_PAGO[c.pago.estado].texto.toLowerCase()}.</p>
      )}
      {onReembolsar && c.pago?.accion && (
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="danger" size="tabla" onClick={onReembolsar}>
            {BOTON_DE_ACCION[c.pago.accion]}
          </Button>
        </div>
      )}
      {conBotones && abierta && c.origen !== "EN_LINEA" && (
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

/**
 * Cancelar una reservación. El texto dice, antes de confirmar, si la clase vuelve al paquete o se pierde (según las horas de
 * Ajustes). Solo Gerente y Dueño ven «Devolver la clase de todos modos», que pide un motivo; el Operador cancela con la regla sin
 * indulto (la API también lo rechaza).
 */
function CancelarReservacion({
  reservacion: r,
  socio,
  token,
  puedeDevolver,
  onClose,
  onHecho,
}: {
  reservacion: ReservacionDeSocio;
  socio: DetalleSocio;
  token: string;
  puedeDevolver: boolean;
  onClose: () => void;
  onHecho: () => void;
}) {
  const [devolver, setDevolver] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tarde = !r.devolveria;
  const faltaMotivo = intento && devolver && !motivo.trim();

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setIntento(true);
    if (devolver && !motivo.trim()) return;
    setEnviando(true);
    setError(null);
    try {
      await cancelarReservacion(token, r.id, devolver ? { devolver: true, motivo: motivo.trim() } : {});
      onHecho();
    } catch (err) {
      setError(mensajeDe(err, "No se pudo cancelar la reservación"));
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Cancelar reservación"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={enviando}>
            Mantener reservación
          </Button>
          <Button type="submit" form="forma-cancelar-reservacion" variant="danger" disabled={enviando}>
            Cancelar reservación
          </Button>
        </>
      }
    >
      <form id="forma-cancelar-reservacion" onSubmit={confirmar} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-admin-ink">
          {r.disciplina} de {socio.nombre} · {fechaLarga(r.fecha)} · {r.hora}.
        </p>
        <p className="text-sm text-admin-ink">
          {r.cancelacionLibre
            ? "Esta reservación es de cancelación libre porque cambió el horario de la clase: la clase se devuelve al paquete."
            : tarde
              ? `Faltan ${tiempoRestante(r.inicio)} para la clase (menos de ${r.horasCancelacion} horas): si se cancela, la clase se pierde (no vuelve al paquete).`
              : `Faltan ${tiempoRestante(r.inicio)} para la clase (${r.horasCancelacion} horas o más): la clase se devuelve al paquete.`}
        </p>
        {tarde && !r.cancelacionLibre && puedeDevolver && (
          <>
            <Opcion type="checkbox" checked={devolver} onChange={(e) => setDevolver(e.target.checked)} etiqueta="Devolver la clase de todos modos" ayuda="Queda registrado con tu nombre y el motivo." />
            {devolver && (
              <Campo etiqueta="Motivo" error={faltaMotivo ? "Escribe el motivo." : undefined}>
                <textarea className="admin-input min-h-20" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
              </Campo>
            )}
          </>
        )}
        <ErrorBanner texto={error} />
      </form>
    </Modal>
  );
}
