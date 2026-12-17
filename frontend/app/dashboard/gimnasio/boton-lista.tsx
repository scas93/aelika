"use client";

import { useRouter } from "next/navigation";
import type { ClaseGimnasio } from "@/lib/api";
import { ESTADO_LISTA } from "./modelo";
import Badge from "../_components/Badge";
import Button from "../_components/Button";

/** El estado de la lista de una clase y su botón: «Tomar lista» (abierta), «Ver lista» (cerrada). Antes de abrir y en clases canceladas no muestra nada. */
export default function BotonLista({ clase: c, conEstado = true }: { clase: Pick<ClaseGimnasio, "id" | "disciplina" | "hora" | "lista">; conEstado?: boolean }) {
  const router = useRouter();
  if (c.lista !== "ABIERTA" && c.lista !== "CERRADA") return null;
  const cerrada = c.lista === "CERRADA";
  return (
    <>
      {cerrada && conEstado && <Badge variant={ESTADO_LISTA.CERRADA.variante}>{ESTADO_LISTA.CERRADA.texto}</Badge>}
      <Button
        type="button"
        variant={cerrada ? "secondary" : "primary"}
        size="tabla"
        aria-label={`${cerrada ? "Ver lista" : "Tomar lista"} de ${c.disciplina} de las ${c.hora}`}
        onClick={() => router.push(`/dashboard/gimnasio/lista/${c.id}`)}
      >
        {cerrada ? "Ver lista" : "Tomar lista"}
      </Button>
    </>
  );
}
