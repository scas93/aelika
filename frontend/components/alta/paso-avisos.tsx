"use client";

import { useCallback, useEffect, useState } from "react";
import { deleteNotificacionCanal, fetchAvisosAlta, guardarAvisosAlta, type AvisosAlta, type EleccionAvisos } from "@/lib/api";
import { CORREO_VALIDO, MSG_CORREO_INVALIDO } from "@/lib/correo";
import { useConexionTelegram } from "@/lib/use-conexion-telegram";
import GuiaTelegram from "@/components/guia-telegram";
import Aviso from "./aviso";
import Casilla from "./casilla";
import { errorDeAlta, type ErrorAlta } from "./errores";
import MarcoAlta from "./marco";
import { BotonAlta, Campo } from "./ui";

// Lo elegido sin guardar sobrevive a cerrar la pestaña a la mitad.
const llave = (correo: string) => `aelika_alta_avisos:${correo}`;
function leerBorrador(correo: string): EleccionAvisos | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(llave(correo)) ?? "null") as EleccionAvisos | null;
  } catch {
    return null;
  }
}

/** Paso 7: por dónde se entera de cada pedido. No se avanza sin un canal que de verdad pueda avisar. */
export default function PasoAvisos({ token, correo, onListo, onAtras }: { token: string; correo: string; onListo: () => void; onAtras: () => void }) {
  const [datos, setDatos] = useState<AvisosAlta | null>(null);
  const [eleccion, setEleccion] = useState<EleccionAvisos | null>(null);
  const [errorCarga, setErrorCarga] = useState<ErrorAlta | null>(null);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [intentado, setIntentado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  /** Estado real del servidor. Recién conectado Telegram, su casilla queda marcada. */
  const refrescar = useCallback(async () => {
    const d = await fetchAvisosAlta(token);
    // Ya se terminó este paso (en otra pestaña o equipo): no se repite.
    if (d.pasoAlta == null) return onListo();
    setDatos(d);
    setEleccion((actual) => {
      const hecho = (d.pasoAlta ?? 0) > 7;
      const propuesta = hecho
        ? { correo: d.correo.activo, correoDestino: d.correo.destino || correo, telegram: d.telegram.activo }
        : { correo: true, correoDestino: d.correo.destino || correo, telegram: d.telegram.conectado };
      const base = actual ?? leerBorrador(correo) ?? propuesta;
      const nueva = d.telegram.conectado && !actual && !hecho ? { ...base, telegram: true } : base;
      // Un canal de correo que no se puede encender desde aquí no queda marcado.
      return d.correo.bloqueado ? { ...nueva, correo: false } : nueva;
    });
  }, [token, correo, onListo]);

  const cargar = useCallback(async () => {
    try {
      await refrescar();
      setErrorCarga(null);
    } catch (err) {
      setErrorCarga(errorDeAlta(err));
    }
  }, [refrescar]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const conectado = datos?.telegram.conectado ?? false;
  const telegram = useConexionTelegram({
    token,
    quiere: Boolean(eleccion?.telegram),
    conectado,
    disponible: datos?.telegram.disponible ?? true,
    refrescar,
  });

  const comun = { paso: 7 as const, correo, titulo: "¿Cómo te avisamos?", secundario: { texto: "Atrás", onClick: onAtras } };

  if (!datos || !eleccion) {
    return (
      <MarcoAlta
        {...comun}
        descripcion={errorCarga ? "Tu negocio ya está creado. Falta cargar este paso." : "Cargando tu negocio..."}
        tituloError="No pudimos cargar tu negocio"
        error={errorCarga}
        onReintentar={() => void cargar()}
        continuar={null}
        onSubmit={() => undefined}
      />
    );
  }

  const correoInvalido = eleccion.correo && !CORREO_VALIDO.test(eleccion.correoDestino.trim());
  const sinCanal = !eleccion.correo && !(eleccion.telegram && conectado);

  function elegir(parte: Partial<EleccionAvisos>) {
    const nueva = { ...eleccion!, ...parte };
    setEleccion(nueva);
    setError(null);
    localStorage.setItem(llave(correo), JSON.stringify(nueva));
  }

  async function desconectar() {
    if (!datos?.telegram.canalId) return;
    setError(null);
    try {
      elegir({ telegram: false });
      await deleteNotificacionCanal(token, datos.telegram.canalId);
      await refrescar();
    } catch (err) {
      setError(errorDeAlta(err));
    }
  }

  async function continuar(e: EleccionAvisos) {
    setIntentado(true);
    setError(null);
    if (correoInvalido || sinCanal) return;
    setEnviando(true);
    try {
      await guardarAvisosAlta(token, { ...e, correoDestino: e.correoDestino.trim() });
      localStorage.removeItem(llave(correo));
      onListo();
    } catch (err) {
      setError(errorDeAlta(err));
      setEnviando(false);
    }
  }

  return (
    <MarcoAlta
      {...comun}
      descripcion="Elige dónde quieres enterarte de cada pedido nuevo."
      error={error}
      enviando={enviando}
      onSubmit={() => void continuar(eleccion)}
    >
      {datos.correo.bloqueado ? (
        <Aviso tono="info" titulo="El aviso por correo no se puede encender aquí">
          Tu canal de correo está apagado o incompleto y no lo cambiamos, para no tocar los correos a tus clientes. Conecta Telegram.
        </Aviso>
      ) : (
        <Casilla
          nombre="Avisarme por correo"
          ayuda="Te llega un aviso cada vez que alguien haga un pedido."
          marcada={eleccion.correo}
          onChange={(v) => elegir({ correo: v })}
        />
      )}
      {eleccion.correo && (
        <Campo
          etiqueta="Correo para avisos"
          type="email"
          autoComplete="email"
          value={eleccion.correoDestino}
          onChange={(e) => elegir({ correoDestino: e.target.value })}
          error={intentado && correoInvalido ? MSG_CORREO_INVALIDO : null}
          ayuda="Por defecto usamos el correo de tu cuenta. Puedes poner otro."
        />
      )}

      <div className="flex flex-col gap-2">
        <Casilla
          nombre="Avisarme por Telegram"
          ayuda="Te llega un mensaje a Telegram cada vez que alguien haga un pedido."
          marcada={eleccion.telegram}
          onChange={(v) => elegir({ telegram: v })}
        />
        {(conectado || !telegram.noDisponible) && (
          <div className="flex flex-wrap items-center gap-4 pl-9">
            <span className={`rounded-full bg-alta-sunken px-2.5 py-0.5 text-xs font-extrabold ${conectado ? "text-alta-success" : "text-alta-ink-body"}`}>
              {conectado ? "Conectado" : "Sin conectar"}
            </span>
            {conectado ? (
              <BotonAlta type="button" variante="secundario" onClick={() => void desconectar()} className="min-h-10! flex-none! px-4! text-sm!">
                Desconectar
              </BotonAlta>
            ) : (
              !eleccion.telegram && (
                <BotonAlta type="button" variante="secundario" onClick={() => elegir({ telegram: true })} className="min-h-10! flex-none! px-4! text-sm!">
                  Conectar Telegram
                </BotonAlta>
              )
            )}
          </div>
        )}
        {conectado && <p className="pl-9 text-[13px] leading-normal text-alta-ink-muted">Listo. Los avisos te llegarán a tu Telegram.</p>}
      </div>

      {eleccion.telegram && !conectado && !telegram.noDisponible && <GuiaTelegram tono="alta" conexion={telegram} />}

      {telegram.noDisponible && !conectado && (
        <Aviso tono="info" titulo="Telegram no está disponible por ahora">
          Puedes continuar con el aviso por correo y conectar Telegram después.
        </Aviso>
      )}
      {intentado && sinCanal ? (
        <Aviso tono="error" titulo="Elige al menos un aviso">
          Deja el correo encendido o conecta Telegram antes de continuar.
        </Aviso>
      ) : (
        !conectado &&
        !telegram.noDisponible &&
        eleccion.correo && (
          <Aviso tono="info" titulo="Puedes publicar solo con aviso por correo">
            {eleccion.telegram ? "Telegram todavía no está conectado. Conéctalo cuando quieras desde tu panel." : "Conecta Telegram cuando quieras desde tu panel."}
          </Aviso>
        )
      )}
    </MarcoAlta>
  );
}
