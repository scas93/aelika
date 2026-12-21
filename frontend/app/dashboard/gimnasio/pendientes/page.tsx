"use client";

import { useCallback, useState } from "react";
import { confirmarSolicitud, descartarSolicitud, fetchSolicitudes, type SolicitudPanel } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { avisarPendientes } from "../pendientes-aviso";
import { dinero, diaYMes, fechaConAnio, telefonoBonito } from "../modelo";
import { Campo, ErrorBanner, Nota, TEXTO_SUAVE, mensajeDe, useCarga } from "../ui";
import Aviso from "../../_components/Aviso";
import Badge from "../../_components/Badge";
import Button from "../../_components/Button";
import Card from "../../_components/Card";
import Modal from "../../_components/Modal";
import Table from "../../_components/Table";

function Estado({ s }: { s: SolicitudPanel }) {
  if (s.caduca === "HOY") return <Badge variant="peligro">Caduca hoy</Badge>;
  if (s.caduca === "MANANA") return <Badge variant="advertencia">Caduca mañana</Badge>;
  return <Badge variant="advertencia">Pendiente</Badge>;
}

/** Socios que pidieron un paquete para pagarlo en recepción (los 3 roles). Solo aparecen las vigentes. */
export default function PendientesPage() {
  const { token } = useSession();
  const { datos, error, cargar } = useCarga(useCallback(() => fetchSolicitudes(token), [token]));
  const [confirmando, setConfirmando] = useState<SolicitudPanel | null>(null);
  const [descartando, setDescartando] = useState<SolicitudPanel | null>(null);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  async function resolver(accion: () => Promise<string>, porDefecto: string) {
    setEnviando(true);
    setFallo(null);
    setHecho(null);
    try {
      setHecho(await accion());
    } catch (e) {
      setFallo(mensajeDe(e, porDefecto));
    } finally {
      setConfirmando(null);
      setDescartando(null);
      setEnviando(false);
      // También tras un error: otra persona pudo resolverla.
      await cargar();
      avisarPendientes();
    }
  }

  const confirmar = (s: SolicitudPanel) =>
    resolver(async () => {
      const r = await confirmarSolicitud(token, s.id);
      return r.compra.estado === "EN_COLA"
        ? `Pago confirmado. ${s.paquete} de ${r.socio.nombre} quedó en cola.`
        : `Pago confirmado. ${s.paquete} de ${r.socio.nombre} ya está activo.`;
    }, "No se pudo confirmar el pago");

  const descartar = (s: SolicitudPanel) =>
    resolver(async () => {
      await descartarSolicitud(token, s.id, motivo.trim());
      return `Descartaste la solicitud de ${s.socio.nombre}.`;
    }, "No se pudo descartar la solicitud");

  // En la tabla van una sobre otra para que las siete columnas quepan sin desplazarse.
  const acciones = (s: SolicitudPanel, apiladas = false) => (
    <span className={`flex justify-end gap-2 [&>button]:whitespace-nowrap ${apiladas ? "flex-col" : "flex-wrap"}`}>
      <Button size="tabla" disabled={!!s.impedimento} aria-label={`Confirmar pago de ${s.socio.nombre}`} onClick={() => setConfirmando(s)}>
        Confirmar pago
      </Button>
      <Button
        size="tabla"
        variant="secondary"
        aria-label={`Descartar la solicitud de ${s.socio.nombre}`}
        onClick={() => {
          setMotivo("");
          setDescartando(s);
        }}
      >
        Descartar
      </Button>
    </span>
  );
  const socio = (s: SolicitudPanel) => (
    <span className="block">
      <span className="block whitespace-nowrap font-semibold">{s.socio.nombre}</span>
      <span className={`block whitespace-nowrap ${TEXTO_SUAVE}`}>{telefonoBonito(s.socio.telefono)}</span>
      {s.impedimento && <span className="block text-sm text-red-600">{s.impedimento}</span>}
    </span>
  );

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  return (
    <div className="flex flex-col gap-4">
      <p className={TEXTO_SUAVE}>Socios que pidieron un paquete para pagarlo en recepción.</p>
      {hecho && <Aviso>{hecho}</Aviso>}
      <ErrorBanner texto={fallo ?? error} />
      {datos.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-base font-bold text-admin-ink">No hay pagos pendientes</h2>
          <p className={TEXTO_SUAVE}>Cuando un socio pida un paquete para pagarlo en recepción, aparece aquí.</p>
        </Card>
      ) : (
        <>
          <Nota titulo="Las solicitudes caducan solas">
            Después de la fecha límite ya no se pueden confirmar. El socio vuelve a pedir su paquete desde la tienda.
          </Nota>
          {/* La tabla de siete columnas solo cabe en pantallas anchas; debajo, tarjetas. */}
          <div className="max-xl:hidden">
            <Table
              data={datos}
              rowKey={(s) => s.id}
              columns={[
                { key: "socio", header: "Socio", render: socio },
                { key: "paquete", header: "Paquete", render: (s) => s.paquete },
                { key: "monto", header: "Monto", align: "right", render: (s) => dinero(s.precio) },
                { key: "pidio", header: "Pidió el", render: (s) => diaYMes(s.pidioEl) },
                { key: "antes", header: "Págalo antes del", render: (s) => diaYMes(s.pagarAntesDel) },
                { key: "estado", header: "Estado", render: (s) => <Estado s={s} /> },
                { key: "acciones", header: "", align: "right", render: (s) => acciones(s, true) },
              ]}
            />
          </div>
          <ul className="grid gap-3 md:grid-cols-2 xl:hidden">
            {datos.map((s) => (
              <li key={s.id}>
                <Card padding={16} className="flex flex-col gap-2 text-sm text-admin-ink">
                  <span className="flex items-start justify-between gap-2">
                    {socio(s)}
                    <Estado s={s} />
                  </span>
                  <span>
                    {s.paquete} · <span className="font-semibold">{dinero(s.precio)}</span>
                  </span>
                  <span className={TEXTO_SUAVE}>
                    Pidió el {fechaConAnio(s.pidioEl)}
                    <br />
                    Págalo antes del {fechaConAnio(s.pagarAntesDel)}
                  </span>
                  {acciones(s)}
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      {confirmando && (
        <Modal
          open
          onClose={() => setConfirmando(null)}
          title="¿Confirmar el pago?"
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setConfirmando(null)}>
                Todavía no
              </Button>
              <Button type="button" disabled={enviando} onClick={() => void confirmar(confirmando)}>
                Confirmar pago recibido
              </Button>
            </>
          }
        >
          <p className={TEXTO_SUAVE}>Confirma que el socio ya pagó. El paquete se activa al confirmar.</p>
          <dl className="flex flex-col gap-1 text-sm text-admin-ink">
            {[
              ["Socio", confirmando.socio.nombre],
              ["Paquete", confirmando.paquete],
              ["Monto", dinero(confirmando.precio)],
              ["Se activa", confirmando.seActiva === "COLA" ? "En cola: al terminar el paquete activo" : "Hoy, al confirmar"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-admin-ink-soft">{k}</dt>
                <dd className="text-right font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {descartando && (
        <Modal
          open
          onClose={() => setDescartando(null)}
          title="¿Descartar la solicitud?"
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setDescartando(null)}>
                Mantener
              </Button>
              <Button type="button" disabled={enviando} onClick={() => void descartar(descartando)}>
                Descartar solicitud
              </Button>
            </>
          }
        >
          <p className="text-sm text-admin-ink">
            {descartando.socio.nombre} pidió {descartando.paquete}, {dinero(descartando.precio)}. No se cobró nada. Podrá volver a pedir un
            paquete desde la tienda.
          </p>
          <Campo etiqueta="Motivo" opcional>
            <input className="admin-input" value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} />
          </Campo>
        </Modal>
      )}
    </div>
  );
}
