"use client";

import { useState } from "react";
import LogoNegocio from "@/components/marca/logo-negocio";

export type FondoLogo = "CLARO" | "OSCURO";

// Con fondo se deja un margen alrededor; sin fondo el logo trae el suyo y llena el espacio.
const FONDOS: Record<FondoLogo, string> = {
  CLARO: "bg-white p-1 ring-1 ring-black/10",
  OSCURO: "bg-[#0b0b14] p-1",
};

/**
 * Logo de un gimnasio donde la tienda muestra sus iniciales. Se ve completo (nunca se recorta ni se deforma): 36 px de
 * alto y el ancho de su proporción, entre 36 y 112 px. Sin logo, o si la imagen no carga, las iniciales de siempre.
 */
export default function LogoGimnasio({ nombre, logoUrl, fondo, onError }: { nombre: string; logoUrl: string | null; fondo?: FondoLogo | null; onError?: () => void }) {
  const [rota, setRota] = useState<string | null>(null);
  if (!logoUrl || rota === logoUrl) return <LogoNegocio nombre={nombre} logoUrl={null} mostrarIniciales className="size-9 text-[13px]" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- URL del negocio (R2) o archivo elegido sin guardar
    <img
      src={logoUrl}
      alt=""
      data-testid="logo-gimnasio"
      className={`h-9 w-auto min-w-9 max-w-28 shrink-0 rounded-lg object-contain ${fondo ? FONDOS[fondo] : ""}`}
      onError={() => {
        setRota(logoUrl);
        onError?.();
      }}
    />
  );
}
