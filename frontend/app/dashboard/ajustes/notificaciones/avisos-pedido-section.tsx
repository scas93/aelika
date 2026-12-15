"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  createNotificacionCanal,
  deleteNotificacionCanal,
  fetchAvisoPedidoNuevo,
  guardarAvisoPedidoNuevo,
  updateNotificacionCanal,
  type EstadoAvisoPedidoNuevo,
  type NotificacionCanalConfig,
} from "@/lib/api";
import { CORREO_VALIDO, MSG_CORREO_INVALIDO } from "@/lib/correo";
import { useConexionTelegram } from "@/lib/use-conexion-telegram";
import GuiaTelegram from "@/components/guia-telegram";
import Button from "../../_components/Button";
import Badge from "../../_components/Badge";
import Modal from "../../_components/Modal";
import ToggleSwitch from "../../_components/ToggleSwitch";
import { AVISOS_CAMBIARON } from "../../_components/AlertaSinAviso";
import { CanalCardShell } from "./canal-card-shell";

const avisarCambio = () => window.dispatchEvent(new Event(AVISOS_CAMBIARON));

/** Menudeo: por dónde se entera el negocio de un pedido nuevo. Las mismas reglas que el paso 7 del alta. */
export default function AvisosPedidoSection({
  token,
  correoCuenta,
  nombreNegocio,
  canales,
  onChange,
}: {
  token: string;
  correoCuenta: string;
  nombreNegocio: string;
  canales: NotificacionCanalConfig[] | null;
  onChange: () => Promise<void>;
}) {
  const canalCorreo = canales?.find((c) => c.tipo === "CORREO") ?? null;
  const remitenteGuardado = typeof canalCorreo?.config.nombreRemitente === "string" ? canalCorreo.config.nombreRemitente : "";

  const [estado, setEstado] = useState<EstadoAvisoPedidoNuevo | null>(null);
  const [correoActivo, setCorreoActivo] = useState(false);
  const [destino, setDestino] = useState("");
  const [remitente, setRemitente] = useState<string | null>(null);
  const [telegramActivo, setTelegramActivo] = useState(false);
  const [quiereConectar, setQuiereConectar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intentado, setIntentado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  const cargar = useCallback(async () => {
    const e = await fetchAvisoPedidoNuevo(token);
    setEstado(e);
    setCorreoActivo(e.correo.activo);
    setDestino(e.correo.destino || correoCuenta);
    setTelegramActivo(e.telegram.activo);
  }, [token, correoCuenta]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    cargar().catch((err) => setError(err instanceof ApiError ? err.message : "Revisa tu conexión e inténtalo de nuevo."));
  }, [cargar]);

  /** Mientras se espera a Telegram: actualiza solo su estado, sin pisar lo que se está editando. */
  const refrescar = useCallback(async () => {
    const e = await fetchAvisoPedidoNuevo(token);
    setEstado(e);
    if (!e.telegram.conectado) return;
    setTelegramActivo(e.telegram.activo);
    setQuiereConectar(false);
    avisarCambio();
    await onChange();
  }, [token, onChange]);

  const conectado = estado?.telegram.conectado ?? false;
  const telegram = useConexionTelegram({
    token,
    quiere: quiereConectar,
    conectado,
    disponible: estado?.telegram.disponible ?? true,
    refrescar,
  });

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    setIntentado(true);
    setError(null);
    setGuardado(false);
    if (correoActivo && !CORREO_VALIDO.test(destino.trim())) return;
    if (!correoActivo && !(telegramActivo && conectado)) {
      setError("Elige al menos un aviso: deja el correo encendido o conecta Telegram.");
      return;
    }
    setGuardando(true);
    try {
      await guardarAvisoPedidoNuevo(token, { correo: correoActivo, correoDestino: destino.trim(), telegram: telegramActivo });
      // El nombre de remitente también lo usan los correos a tus clientes.
      const nombre = (remitente ?? "").trim();
      if (remitente !== null && nombre && nombre !== remitenteGuardado) {
        const actual = canalCorreo?.config ?? { correoDestino: correoActivo ? destino.trim() : undefined };
        const config = { ...actual, ...(correoActivo ? { correoDestino: destino.trim() } : {}), nombreRemitente: nombre };
        if (canalCorreo) await updateNotificacionCanal(token, canalCorreo.id, { config });
        else await createNotificacionCanal(token, { tipo: "CORREO", config });
      }
      await cargar();
      await onChange();
      setRemitente(null);
      setIntentado(false);
      setGuardado(true);
      avisarCambio();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se guardó tu cambio. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  async function desconectar() {
    if (!estado?.telegram.canalId) return;
    setError(null);
    try {
      await deleteNotificacionCanal(token, estado.telegram.canalId);
      setQuiereConectar(false);
      setTelegramActivo(false);
      setEstado(await fetchAvisoPedidoNuevo(token));
      await onChange();
      avisarCambio();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo desconectar Telegram. Inténtalo de nuevo.");
    } finally {
      setConfirmando(false);
    }
  }

  const correoInvalido = intentado && correoActivo && !CORREO_VALIDO.test(destino.trim());

  return (
    <section id="canales" className="flex scroll-mt-6 flex-col gap-3">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-admin-ink-soft">Avisos de pedidos nuevos</h2>
      {!estado ? (
        <p className={`text-sm ${error ? "text-red-600" : "text-admin-ink-soft"}`}>{error ?? "Cargando tus avisos..."}</p>
      ) : (
        <form noValidate onSubmit={guardar} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
            <CanalCardShell emoji="✉️" iconBg="#EDE9FE" iconColor="#8B5CF6" titulo="Correo">
              <label className="flex items-center justify-between gap-3 text-sm font-semibold text-admin-ink">
                Avisarme por correo
                <ToggleSwitch checked={correoActivo} onChange={() => { setCorreoActivo((v) => !v); setGuardado(false); }} label="Avisarme por correo" disabled={estado.correo.bloqueado} />
              </label>
              {estado.correo.bloqueado && (
                <p className="text-xs text-admin-ink-soft">
                  Tu canal de correo está apagado o incompleto. No lo encendemos desde aquí para no cambiar los correos a tus clientes.
                </p>
              )}
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
                Correo para avisos
                <input
                  type="email"
                  value={destino}
                  onChange={(e) => { setDestino(e.target.value); setGuardado(false); }}
                  disabled={estado.correo.bloqueado}
                  aria-invalid={correoInvalido || undefined}
                  className="admin-input"
                />
                <span className={`text-xs font-normal ${correoInvalido ? "text-red-600" : "text-admin-ink-soft"}`}>
                  {correoInvalido ? MSG_CORREO_INVALIDO : "Revisa que esté bien escrito: ahí te avisamos de cada pedido."}
                </span>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
                Nombre de remitente
                <input
                  value={remitente ?? remitenteGuardado}
                  onChange={(e) => { setRemitente(e.target.value); setGuardado(false); }}
                  disabled={estado.correo.bloqueado}
                  placeholder={nombreNegocio}
                  className="admin-input"
                />
                <span className="text-xs font-normal text-admin-ink-soft">
                  Así se identifica tu negocio en los correos. Salen desde notificaciones@aelika.com.
                </span>
              </label>
            </CanalCardShell>

            <CanalCardShell emoji="💬" iconBg="#DBEAFE" iconColor="#3B82F6" titulo="Telegram">
              <div>{conectado ? <Badge variant="exito">Conectado</Badge> : <Badge variant="neutro">Sin conectar</Badge>}</div>
              {conectado ? (
                <>
                  <label className="flex items-center justify-between gap-3 text-sm font-semibold text-admin-ink">
                    Avisarme por Telegram
                    <ToggleSwitch checked={telegramActivo} onChange={() => { setTelegramActivo((v) => !v); setGuardado(false); }} label="Avisarme por Telegram" disabled={estado.telegram.bloqueado} />
                  </label>
                  {estado.telegram.bloqueado && (
                    <p className="text-xs text-admin-ink-soft">Tu canal de Telegram está apagado. Guardar tus avisos no lo enciende.</p>
                  )}
                  <Button type="button" variant="danger" size="barra" onClick={() => setConfirmando(true)} className="self-start">
                    Desconectar
                  </Button>
                </>
              ) : telegram.noDisponible ? (
                <p className="text-sm text-admin-ink-soft">
                  Telegram no está disponible por ahora. Puedes usar el aviso por correo y conectarlo después.
                </p>
              ) : (
                <>
                  <p className="text-sm text-admin-ink-soft">Te llega un mensaje a Telegram cada vez que alguien haga un pedido.</p>
                  {quiereConectar ? (
                    <GuiaTelegram tono="panel" conexion={telegram} />
                  ) : (
                    <Button type="button" variant="primary" size="barra" onClick={() => setQuiereConectar(true)} className="self-start">
                      Conectar Telegram
                    </Button>
                  )}
                </>
              )}
            </CanalCardShell>
          </div>

          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" size="barra" disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar avisos"}
            </Button>
            {guardado && <span role="status" className="text-sm text-admin-ink-soft">Avisos guardados</span>}
          </div>
        </form>
      )}

      <Modal
        open={confirmando}
        onClose={() => setConfirmando(false)}
        title="¿Desconectar Telegram?"
        footer={
          <>
            <Button variant="primary" onClick={() => void desconectar()}>
              Sí, desconectar
            </Button>
            <Button variant="secondary" onClick={() => setConfirmando(false)}>
              Cancelar
            </Button>
          </>
        }
      >
        <p className="text-sm text-admin-ink-soft">
          {correoActivo && estado?.correo.activo
            ? "Seguirás recibiendo los avisos por correo."
            : "Te quedarás sin avisos de pedidos nuevos hasta que enciendas el correo o vuelvas a conectar Telegram."}
        </p>
      </Modal>
    </section>
  );
}
