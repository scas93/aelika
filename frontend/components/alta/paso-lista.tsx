"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { fetchTienda, type TiendaPublica } from "@/lib/api";
import { sinProtocolo } from "@/lib/resumen-alta";
import QrTienda, { TEXTOS_QR, useCopiarLiga, useDescargaQr } from "@/components/qr-tienda";
import Aviso from "./aviso";
import { BotonAlta, Campo, FOCO } from "./ui";

/** Paso 10: la tienda ya está publicada. Va aparte del marco: no es un paso que se guarde. */
export default function PasoLista({ token, correo, onProducto, onPanel }: { token: string; correo?: string; onProducto: () => void; onPanel: () => void }) {
  const [tienda, setTienda] = useState<TiendaPublica | null>(null);
  const [fallo, setFallo] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setTienda(await fetchTienda(token));
      setFallo(false);
    } catch {
      setFallo(true);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const qr = useDescargaQr(tienda?.slug ?? "tienda");
  const liga = useCopiarLiga(tienda?.url ?? "");

  return (
    <main className="flex min-h-screen w-full flex-1 flex-col bg-alta-page font-alta text-alta-ink [color-scheme:light]">
      <header className="flex min-h-14 items-center justify-between gap-4 px-4 pb-2 pt-3 md:min-h-[72px] md:border-b md:border-alta-line md:bg-white md:px-8 md:py-0">
        <Image src="/marca/aelika-logo-color-claro.svg" alt="aelika" width={116} height={26} className="h-[26px] w-auto" priority />
        {correo && <span className="hidden truncate text-sm font-semibold text-alta-ink-muted md:block">{correo}</span>}
      </header>
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-4 pb-8 pt-2 md:box-content md:px-8 md:py-12">
        <section className="flex flex-col gap-4 rounded-[20px] border border-alta-line bg-white px-4 py-6 md:px-6">
          <h1 className="text-xl font-bold leading-tight">Tu tienda está lista</h1>
          {!tienda ? (
            fallo ? (
              <Aviso tono="error" titulo="Tu tienda ya está publicada" accion={{ texto: "Reintentar", onClick: () => void cargar() }}>
                No pudimos cargar tu liga. Revisa tu conexión.
              </Aviso>
            ) : (
              <p className="text-[15px] text-alta-ink-body">Cargando tu liga...</p>
            )
          ) : (
            <>
              <p className="text-[15px] leading-normal text-alta-ink-body">
                {tienda.tieneProductos ? "Ya tienes tu liga y tu código QR." : "Ya tienes tu liga y tu código QR. Falta agregar lo que vendes para empezar a recibir pedidos."}
              </p>
              <span className="self-start rounded-full bg-alta-sunken px-2.5 py-0.5 text-xs font-extrabold text-alta-success">Publicada</span>
              {!tienda.tieneProductos && (
                <Aviso tono="info" titulo="Todavía no tienes productos">
                  Agrega el primero desde tu panel para que tus clientes puedan comprar.
                </Aviso>
              )}
              <Campo etiqueta="Tu liga" readOnly value={sinProtocolo(tienda.url)} ayuda="Compártela por mensaje, en redes o donde atiendas." onFocus={(e) => e.target.select()} />
              <div className="flex flex-col items-center gap-2">
                <QrTienda url={tienda.url} lienzo={qr.lienzo} />
                <p className="text-center text-[13px] text-alta-ink-muted">Imprime tu código QR y ponlo en tu mostrador.</p>
              </div>
              <p role="status" className="text-center text-sm font-bold text-alta-success empty:hidden">
                {liga.estado === "copiada" ? TEXTOS_QR.copiada : ""}
              </p>
              {(liga.estado === "fallo" || qr.fallo) && (
                <p role="alert" className="text-center text-sm font-semibold text-alta-pink-text">
                  {qr.fallo ? TEXTOS_QR.sinDescarga : TEXTOS_QR.sinCopiar}
                </p>
              )}
              <div className="flex gap-3 md:justify-end">
                <BotonAlta type="button" variante="secundario" onClick={() => void liga.copiar()}>
                  Copiar liga
                </BotonAlta>
                <BotonAlta type="button" onClick={onProducto} className="whitespace-nowrap">
                  Agregar producto
                </BotonAlta>
              </div>
            </>
          )}
        </section>
        <p className="flex justify-center gap-3 text-sm font-bold">
          {tienda && (
            <button type="button" onClick={qr.descargar} className={`min-h-10 underline ${FOCO}`}>
              Descargar QR
            </button>
          )}
          <button type="button" onClick={onPanel} className={`min-h-10 underline ${FOCO}`}>
            Ir a mi panel
          </button>
        </p>
      </div>
    </main>
  );
}
