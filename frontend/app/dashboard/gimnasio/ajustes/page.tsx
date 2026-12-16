"use client";

import { useSession } from "@/lib/session-context";
import GruposAjustes from "../../_components/GruposAjustes";
import { SoloRoles } from "../ui";
import { SECCIONES } from "./secciones";

export default function AjustesGimnasioPage() {
  return (
    <SoloRoles roles={["GERENTE", "DUENO"]}>
      <Indice />
    </SoloRoles>
  );
}

function Indice() {
  const { user } = useSession();
  return <GruposAjustes grupos={[{ titulo: "Negocio", tarjetas: SECCIONES.filter((s) => s.roles.includes(user.rol)) }]} />;
}
