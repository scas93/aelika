"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/lib/session-context";
import { ApiError, fetchTenantSettings, type ModalidadPagoB2b } from "@/lib/api";
import StripeSection from "../stripe-section";
import { estadoStripe, type CuentaStripe } from "@/lib/use-conexion-stripe";
import ModalidadesCobroSection from "../modalidades-cobro-section";
import { mensajeSinAcceso } from "../acceso";
import EfectivoSection from "../efectivo-section";
import VolverAjustesLink from "../volver-link";
import { conTipoConocido } from "../../_components/TipoNoHabilitado";


function AjustesPagosPage() {
  const { user, token } = useSession();

  return (
    <div className="flex flex-col gap-4">
      <VolverAjustesLink />
      {user.rol !== "DUENO" ? (
        <p className="text-sm text-admin-ink-soft">{mensajeSinAcceso(user.rol)}</p>
      ) : (
        <PagosLoader token={token} esMayoreo={user.tenant.tipoStorefront === "RETAIL_B2B"} />
      )}
    </div>
  );
}

function PagosLoader({ token, esMayoreo }: { token: string; esMayoreo: boolean }) {
  const [modalidades, setModalidades] = useState<ModalidadPagoB2b[]>([]);
  const [stripeContactEmail, setStripeContactEmail] = useState<string | null>(null);
  const [cuenta, setCuenta] = useState<CuentaStripe>({ cuenta: false, chargesEnabled: false, payoutsEnabled: false });
  const [aceptaTarjeta, setAceptaTarjeta] = useState(true);
  const [aceptaEfectivo, setAceptaEfectivo] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetchTenantSettings(token)
      .then((settings) => {
        setStripeContactEmail(settings.stripeContactEmail);
        setCuenta({
          cuenta: Boolean(settings.stripeAccountId),
          chargesEnabled: settings.stripeChargesEnabled,
          payoutsEnabled: settings.stripePayoutsEnabled,
        });
        setAceptaTarjeta(settings.aceptaTarjeta ?? true);
        setAceptaEfectivo(settings.aceptaEfectivo ?? true);
        setModalidades(settings.modalidadesCobroB2b ?? []);
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "No se pudo cargar la configuración de Stripe"))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return <p className="text-sm text-admin-ink-soft">Cargando...</p>;
  }
  if (loadError) {
    return <p className="text-sm text-red-600">{loadError}</p>;
  }

  // Mayoreo: modalidades de cobro; la conexión de Stripe no se muestra (todavía no se usa en mayoreo).
  if (esMayoreo) {
    return <ModalidadesCobroSection token={token} activas={modalidades} onUpdated={setModalidades} />;
  }

  // El mismo criterio que la tienda: Stripe con cobros habilitados y la tarjeta sin apagar.
  const tarjetaActiva = aceptaTarjeta && estadoStripe(cuenta) === "conectado";

  return (
    <div className="flex flex-col gap-4">
    <EfectivoSection token={token} aceptaEfectivo={aceptaEfectivo} tarjetaActiva={tarjetaActiva} onUpdated={setAceptaEfectivo} />
    <StripeSection
      token={token}
      stripeContactEmail={stripeContactEmail}
      onStripeContactEmailUpdated={setStripeContactEmail}
      cuenta={cuenta}
      onCuenta={setCuenta}
      aceptaTarjeta={aceptaTarjeta}
      aceptaEfectivo={aceptaEfectivo}
      onAceptaTarjeta={setAceptaTarjeta}
    />
    </div>
  );
}

export default conTipoConocido(AjustesPagosPage);
