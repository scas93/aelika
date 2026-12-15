"use client";

import { useSession } from "@/lib/session-context";
import PuntosEnvioSection from "../puntos-envio-section";
import ReglasEntregaSection from "../reglas-entrega-section";
import { mensajeSinAcceso } from "../acceso";
import VolverAjustesLink from "../volver-link";
import { conTipoConocido } from "../../_components/TipoNoHabilitado";


function AjustesEnviosPage() {
  const { user, token } = useSession();

  return (
    <div className="flex flex-col gap-4">
      <VolverAjustesLink />
      {user.rol !== "DUENO" ? (
        <p className="text-sm text-admin-ink-soft">{mensajeSinAcceso(user.rol)}</p>
      ) : user.tenant.tipoStorefront === "RETAIL_B2B" ? (
        <p className="text-sm text-admin-ink-soft">Esta sección no aplica a negocios de mayoreo.</p>
      ) : (
        <>
          <ReglasEntregaSection token={token} />
          <PuntosEnvioSection token={token} />
        </>
      )}
    </div>
  );
}

export default conTipoConocido(AjustesEnviosPage);
