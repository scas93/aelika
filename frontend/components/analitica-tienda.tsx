"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { capturar } from "@/lib/analitica";

// Montado solo en el layout de /tienda/[slug]: dispara `tienda_vista` una vez por carga, lo que además inicia la
// grabación de la sesión. El comprador es anónimo (no se identifica). No renderiza nada.
export default function AnaliticaTienda() {
  const { slug } = useParams<{ slug: string }>();
  useEffect(() => {
    capturar("tienda_vista", { slug });
  }, [slug]);
  return null;
}
