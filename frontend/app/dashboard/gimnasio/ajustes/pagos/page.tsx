"use client";

import { useCallback, useEffect, useState } from "react";
import { conectarStripeGimnasio, fetchStripeGimnasio, type EstadoStripeGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ErrorBanner, TEXTO_SUAVE, SoloRoles, mensajeDe, useCarga } from "../../ui";
import VolverAjustesLink from "../../../ajustes/volver-link";
import { AJUSTES_GIMNASIO } from "../secciones";
import Aviso from "../../../_components/Aviso";
import Badge from "../../../_components/Badge";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";

const ESTADO: Record<EstadoStripeGimnasio, { texto: string; variante: "neutro" | "advertencia" | "exito"; detalle: string; boton: string }> = {
  SIN_CONECTAR: {
    texto: "Sin conectar",
    variante: "neutro",
    detalle: "Conecta tu cuenta de Stripe para que tus socios paguen sus paquetes con tarjeta. El dinero llega directo a tu cuenta.",
    boton: "Conectar Stripe",
  },
  EN_PROCESO: {
    texto: "En proceso",
    variante: "advertencia",
    detalle: "Falta terminar tu registro en Stripe. Mientras tanto, tus socios solo ven los paquetes que se pagan en efectivo.",
    boton: "Terminar registro en Stripe",
  },
  CONECTADA: {
    texto: "Conectada",
    variante: "exito",
    detalle: "Tu cuenta puede cobrar. Los paquetes con tarjeta ya se ofrecen en tu tienda, incluida la clase de prueba.",
    boton: "Ver mi cuenta en Stripe",
  },
};

export default function PagosGimnasioPage() {
  return (
    <div className="flex flex-col gap-4">
      <VolverAjustesLink href={AJUSTES_GIMNASIO} />
      <SoloRoles roles={["DUENO"]}>
        <Stripe />
      </SoloRoles>
    </div>
  );
}

function Stripe() {
  const { token } = useSession();
  const { datos, error, cargar } = useCarga(useCallback(() => fetchStripeGimnasio(token), [token]));
  const [abriendo, setAbriendo] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);

  // Al volver de Stripe (?stripe=volvio) se relee el estado real.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("stripe")) void cargar();
  }, [cargar]);

  async function conectar() {
    setAbriendo(true);
    setFallo(null);
    try {
      const { url } = await conectarStripeGimnasio(token);
      window.location.assign(url);
    } catch (e) {
      setFallo(mensajeDe(e, "No se pudo abrir Stripe. Intenta de nuevo."));
      setAbriendo(false);
    }
  }

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  const e = ESTADO[datos.estado];
  return (
    <Card className="flex flex-col items-start gap-3">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-bold text-admin-ink">Cobro con tarjeta</h2>
        <Badge variant={e.variante}>{e.texto}</Badge>
      </div>
      <p className={TEXTO_SUAVE}>{e.detalle}</p>
      <p className={TEXTO_SUAVE}>Aelika no cobra comisión por tus ventas; Stripe descuenta la suya. Los precios los defines tú en Paquetes.</p>
      {!datos.configurado && <Aviso tono="ambar">Este entorno no tiene Stripe configurado.</Aviso>}
      {datos.estado === "CONECTADA" && datos.depositosHabilitados === false && (
        <Aviso tono="ambar">Stripe ya te deja cobrar, pero falta completar tus datos bancarios para recibir los depósitos.</Aviso>
      )}
      {fallo && <Aviso tono="rojo">{fallo}</Aviso>}
      {(datos.estado !== "CONECTADA" || datos.depositosHabilitados === false) && datos.configurado && (
        <Button onClick={() => void conectar()} disabled={abriendo}>
          {abriendo ? "Abriendo Stripe..." : datos.estado === "CONECTADA" ? "Completar datos en Stripe" : e.boton}
        </Button>
      )}
    </Card>
  );
}
