"use client";

import { useRef, useState } from "react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";

/** Lado del PNG que se descarga: alcanza para imprimir unos 17 cm a 300 ppp. */
export const LADO_QR = 2048;

export function useDescargaQr(slug: string) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [fallo, setFallo] = useState(false);

  function descargar() {
    try {
      // En pantallas retina el lienzo sale más grande: se copia a uno de tamaño fijo.
      const salida = document.createElement("canvas");
      salida.width = salida.height = LADO_QR;
      const dibujo = salida.getContext("2d")!;
      dibujo.imageSmoothingEnabled = false;
      dibujo.drawImage(lienzo.current!, 0, 0, LADO_QR, LADO_QR);
      const datos = salida.toDataURL("image/png");
      if (!datos.startsWith("data:image/png")) throw new Error("sin imagen");
      const a = document.createElement("a");
      a.href = datos;
      a.download = `qr-${slug}.png`;
      a.click();
      setFallo(false);
    } catch {
      setFallo(true);
    }
  }
  return { lienzo, fallo, descargar };
}

/** QR en pantalla y, oculto, el lienzo en alta resolución que se descarga (con su margen blanco). */
export default function QrTienda({ url, lienzo, lado = 200 }: { url: string; lienzo: React.Ref<HTMLCanvasElement>; lado?: number }) {
  return (
    <>
      <QRCodeSVG value={url} size={lado} level="M" marginSize={2} role="img" aria-label="Código QR de tu tienda" />
      <QRCodeCanvas ref={lienzo} value={url} size={LADO_QR} level="M" marginSize={4} style={{ display: "none" }} />
    </>
  );
}

/** «Copiar liga» con su confirmación; si el navegador no deja, se pide copiarla a mano. */
export function useCopiarLiga(url: string) {
  const [estado, setEstado] = useState<"copiada" | "fallo" | null>(null);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setEstado("copiada");
    } catch {
      setEstado("fallo");
    }
  }
  return { estado, copiar };
}

export const TEXTOS_QR = {
  copiada: "Liga copiada",
  sinCopiar: "No pudimos copiar la liga. Selecciónala y cópiala a mano.",
  sinDescarga: "No pudimos descargar el QR. Inténtalo de nuevo.",
};
