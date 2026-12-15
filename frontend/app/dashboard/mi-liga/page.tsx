"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ApiError, fetchTienda, publicarTienda, type PasoFaltante, type TiendaPublica } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { loadSession, saveSession } from "@/lib/session";
import { sinProtocolo } from "@/lib/resumen-alta";
import QrTienda, { TEXTOS_QR, useCopiarLiga, useDescargaQr } from "@/components/qr-tienda";
import { PREGUNTA_PUBLICAR, TEXTO_PUBLICAR } from "@/components/alta/dialogo";
import Aviso from "../_components/Aviso";
import Badge from "../_components/Badge";
import Button from "../_components/Button";
import Card from "../_components/Card";
import Modal from "../_components/Modal";

/** Dónde se completa cada dato cuando la tienda en borrador ya no tiene el alta en curso. */
const DONDE: Record<number, string> = { 5: "/dashboard/ajustes/negocio", 6: "/dashboard/ajustes/pagos" };

export default function MiLigaPage() {
  const { token, user } = useSession();
  const [tienda, setTienda] = useState<TiendaPublica | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [faltan, setFaltan] = useState<PasoFaltante[]>([]);
  const enCurso = useRef(false);

  const cargar = useCallback(async () => {
    try {
      setTienda(await fetchTienda(token));
      setErrorCarga(false);
    } catch {
      setErrorCarga(true);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const qr = useDescargaQr(tienda?.slug ?? "tienda");
  const liga = useCopiarLiga(tienda?.url ?? "");

  if (errorCarga && !tienda) {
    return (
      <Aviso tono="rojo">
        No pudimos cargar tu liga. Revisa tu conexión.{" "}
        <button type="button" onClick={() => void cargar()} className="font-bold underline">
          Reintentar
        </button>
      </Aviso>
    );
  }
  if (!tienda) return <p className="text-sm text-admin-ink-soft">Cargando...</p>;
  if (!tienda.aplica) return <p className="text-sm text-admin-ink-soft">Tu negocio no tiene una tienda de menudeo.</p>;

  const publicada = tienda.estadoTienda === "PUBLICADA";
  const esDueno = user.rol === "DUENO";

  async function publicar() {
    if (enCurso.current) return;
    enCurso.current = true;
    setEnviando(true);
    setError(null);
    setFaltan([]);
    try {
      await publicarTienda(token);
      const sesion = loadSession();
      if (sesion) saveSession({ ...sesion, pasoAlta: undefined });
      await cargar();
    } catch (err) {
      if (err instanceof ApiError && err.code === "FALTAN_PASOS") setFaltan((err.datos?.faltan as PasoFaltante[]) ?? []);
      else setError(err instanceof ApiError && err.status < 500 ? err.message : "No pudimos publicar tu tienda. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      enCurso.current = false;
      setEnviando(false);
      setConfirmando(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Badge variant={publicada ? "exito" : "neutro"}>{publicada ? "Publicada" : "Borrador"}</Badge>
      </div>

      {!publicada && (
        <Aviso tono="ambar">
          <b>Tu tienda está en borrador.</b> Tus clientes todavía no pueden verla. Publícala para empezar a recibir pedidos.
          {!esDueno && " Solo el Admin puede publicarla."}
        </Aviso>
      )}
      {faltan.length > 0 && (
        <Aviso tono="rojo">
          Todavía no puedes publicar. Completa esto primero:{" "}
          {faltan.map((f) => (
            <Link key={f.paso} href={tienda.pasoAlta ? "/registrar-negocio" : (DONDE[f.paso] ?? "/dashboard/ajustes")} className="mr-3 font-bold underline">
              {f.titulo}
            </Link>
          ))}
        </Aviso>
      )}
      {error && <Aviso tono="rojo">{error}</Aviso>}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <div className="flex flex-col gap-3">
            <h2 className="text-base font-extrabold text-admin-ink">Tu liga</h2>
            <p className="text-sm text-admin-ink-soft">Es la dirección de tu tienda.</p>
            <label className="flex flex-col gap-1 text-sm font-semibold text-admin-ink">
              Liga de tu tienda
              <input
                readOnly
                value={sinProtocolo(tienda.url)}
                onFocus={(e) => e.target.select()}
                className="w-full rounded-lg border border-admin-border bg-white px-3 py-2 text-base font-normal"
              />
            </label>
            <p className="text-xs text-admin-ink-soft">
              {publicada ? "Compártela por mensaje, en redes o donde atiendas." : "Esta liga funcionará cuando publiques tu tienda."}
            </p>
            <div className="flex flex-wrap gap-2">
              {publicada && (
                <Button variant="secondary" onClick={() => window.open(tienda.url, "_blank", "noopener")}>
                  Ver mi tienda
                </Button>
              )}
              <Button variant={publicada ? "primary" : "secondary"} onClick={() => void liga.copiar()}>
                Copiar liga
              </Button>
              {!publicada && esDueno && <Button onClick={() => setConfirmando(true)}>Publicar tienda</Button>}
            </div>
            {liga.estado && (
              <p role={liga.estado === "copiada" ? "status" : "alert"} className="text-sm font-semibold text-admin-ink">
                {liga.estado === "copiada" ? TEXTOS_QR.copiada : TEXTOS_QR.sinCopiar}
              </p>
            )}
          </div>
        </Card>
        <Card>
          <div className="flex flex-col items-start gap-3">
            <h2 className="text-base font-extrabold text-admin-ink">Código QR</h2>
            <p className="text-sm text-admin-ink-soft">Imprímelo y ponlo en tu mostrador o en tus empaques.</p>
            <div className="self-center">
              <QrTienda url={tienda.url} lienzo={qr.lienzo} />
            </div>
            <Button variant="secondary" onClick={qr.descargar}>
              Descargar QR
            </Button>
            {qr.fallo && (
              <p role="alert" className="text-sm font-semibold text-admin-ink">
                {TEXTOS_QR.sinDescarga}
              </p>
            )}
          </div>
        </Card>
      </div>

      <Modal
        open={confirmando}
        onClose={() => !enviando && setConfirmando(false)}
        title={PREGUNTA_PUBLICAR}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmando(false)} disabled={enviando}>
              Todavía no
            </Button>
            <Button onClick={() => void publicar()} disabled={enviando}>
              {enviando ? "Un momento..." : "Publicar"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-admin-ink-soft">{TEXTO_PUBLICAR}</p>
      </Modal>
    </div>
  );
}
