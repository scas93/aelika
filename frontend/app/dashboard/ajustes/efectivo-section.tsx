"use client";

import { useState } from "react";
import { ApiError, updateTenantSettings } from "@/lib/api";
import Card from "../_components/Card";
import ToggleSwitch from "../_components/ToggleSwitch";

// Menudeo: interruptor «Aceptar pago al recoger o al recibir». El servidor valida igual (409 sin tarjeta activa).
export default function EfectivoSection({
  token,
  aceptaEfectivo,
  tarjetaActiva,
  onUpdated,
}: {
  token: string;
  aceptaEfectivo: boolean;
  tarjetaActiva: boolean;
  onUpdated: (valor: boolean) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Apagado y sin tarjeta: el efectivo NO se reactiva solo; el negocio no puede cobrar hasta resolverlo.
  const sinMetodos = !aceptaEfectivo && !tarjetaActiva;
  // Encendido y sin tarjeta: no se puede apagar. Apagado y con tarjeta: se puede volver a encender.
  const bloqueado = saving || (aceptaEfectivo && !tarjetaActiva);

  async function alternar() {
    setSaving(true);
    setError(null);
    try {
      const settings = await updateTenantSettings(token, { aceptaEfectivo: !aceptaEfectivo });
      onUpdated(settings.aceptaEfectivo ?? !aceptaEfectivo);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo guardar el cambio");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-extrabold text-admin-ink">Aceptar pago al recoger o al recibir</h2>
            <p className="text-sm text-admin-ink-soft">
              Si lo apagas, tus clientes solo podrán pagar con tarjeta al hacer su pedido.
            </p>
          </div>
          <ToggleSwitch
            checked={aceptaEfectivo}
            onChange={alternar}
            label="Aceptar pago al recoger o al recibir"
            disabled={bloqueado}
          />
        </div>
        {aceptaEfectivo && !tarjetaActiva && (
          <p className="text-sm text-admin-ink-soft">
            Para apagar el pago en efectivo primero necesitas tener activos los cobros con tarjeta (Stripe), más abajo.
          </p>
        )}
        {sinMetodos && (
          <p role="alert" className="text-sm text-red-600">
            Tus cobros con tarjeta no están activos y el pago en efectivo está apagado: tus clientes no pueden pagar ahora y
            no podrán confirmar pedidos. Reactiva los cobros con tarjeta o vuelve a encender el pago en efectivo.
          </p>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Card>
  );
}
