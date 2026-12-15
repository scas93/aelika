"use client";

import { useSession } from "@/lib/session-context";
import DiasSinEntregaSection from "../dias-sin-entrega-section";
import { mensajeSinAcceso, puedeVerAjustes } from "../acceso";
import VolverAjustesLink from "../volver-link";
import { conTipoConocido } from "../../_components/TipoNoHabilitado";


function AjustesDiasSinEntregaPage() {
  const { user, token } = useSession();

  return (
    <div className="flex flex-col gap-4">
      <VolverAjustesLink />
      {!puedeVerAjustes(user.rol) ? (
        <p className="text-sm text-admin-ink-soft">{mensajeSinAcceso(user.rol)}</p>
      ) : user.tenant.tipoStorefront === "HOTEL" ? (
        <p className="text-sm text-admin-ink-soft">Esta sección no aplica a tu negocio.</p>
      ) : (
        <DiasSinEntregaSection token={token} menudeo={user.tenant.tipoStorefront === "RETAIL_B2C"} />
      )}
    </div>
  );
}

export default conTipoConocido(AjustesDiasSinEntregaPage);
