"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "@/lib/session-context";
import { fetchAvisoPedidoNuevo } from "@/lib/api";
import Aviso from "./Aviso";

/** Lo dispara Ajustes → Notificaciones al cambiar los canales, para quitar o mostrar la alerta al momento. */
export const AVISOS_CAMBIARON = "aelika:avisos-cambiaron";

/**
 * Menudeo, solo Admin (es quien puede corregirlo): se muestra en todo el panel cuando ningún canal avisaría de un pedido
 * nuevo. Solo lee; no envía nada. Si no se puede consultar, no se muestra.
 */
export default function AlertaSinAviso() {
  const { user, token } = useSession();
  const pathname = usePathname();
  const corresponde = user.rol === "DUENO" && user.tenant.tipoStorefront === "RETAIL_B2C";
  const [sinCanal, setSinCanal] = useState(false);
  const [cambio, setCambio] = useState(0);

  useEffect(() => {
    const alCambiar = () => setCambio((n) => n + 1);
    window.addEventListener(AVISOS_CAMBIARON, alCambiar);
    return () => window.removeEventListener(AVISOS_CAMBIARON, alCambiar);
  }, []);

  useEffect(() => {
    if (!corresponde) return;
    let cancelado = false;
    fetchAvisoPedidoNuevo(token)
      .then((e) => !cancelado && setSinCanal(e.aplica && !e.algunCanal))
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [token, corresponde, pathname, cambio]);

  if (!corresponde || !sinCanal) return null;
  return (
    <div className="mb-4" role="alert">
      <Aviso tono="ambar" accion={{ label: "Activar avisos", href: "/dashboard/ajustes/notificaciones#canales" }}>
        <strong>No te estamos avisando de los pedidos nuevos.</strong> Enciende el aviso por correo o conecta Telegram.
      </Aviso>
    </div>
  );
}
