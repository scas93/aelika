"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchGimnasioHoy,
  fetchDisputasAbiertas,
  fetchReembolsosAutomaticos,
  fetchStripeGimnasio,
  type ClaseGimnasio,
  type DisputaAbierta,
  type ReembolsoAutomatico,
} from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_CLASE, fechaLarga, sumarDias } from "./gimnasio/modelo";
import BotonLista from "./gimnasio/boton-lista";
import { usePendientes } from "./gimnasio/pendientes-aviso";
import { ErrorBanner, TEXTO_SUAVE, useCarga } from "./gimnasio/ui";
import Badge from "./_components/Badge";
import Button from "./_components/Button";
import Card from "./_components/Card";
import RegistrarCompra from "./gimnasio/socios/registrar-compra";
import ReservarClase from "./gimnasio/socios/reservar-clase";

/** «Hoy» de un gimnasio: las clases del día con sus reservaciones y su ocupación, para los 3 roles. Desde aquí se reserva por un socio. */
export default function InicioGimnasio() {
  const { token, user } = useSession();
  const router = useRouter();
  // undefined = hoy. «Ayer» existe para tomar la lista de las clases de la noche (la lista cierra a las 3 am).
  const [dia, setDia] = useState<string | undefined>(undefined);
  const { datos, error, cargar } = useCarga(useCallback(() => fetchGimnasioHoy(token, dia), [token, dia]));
  const [registrando, setRegistrando] = useState(false);
  const [reservando, setReservando] = useState<ClaseGimnasio | "nueva" | null>(null);
  const pendientes = usePendientes(token, true);
  // Etapa 5a: el Dueño ve un aviso si Stripe no está conectado; Gerente y Dueño ven los pagos reembolsados solos.
  const [sinStripe, setSinStripe] = useState(false);
  const [reembolsos, setReembolsos] = useState<ReembolsoAutomatico[]>([]);
  const [disputas, setDisputas] = useState<DisputaAbierta[]>([]);
  useEffect(() => {
    // Si algo falla, el aviso simplemente no aparece: no es motivo para romper «Hoy».
    if (user.rol === "DUENO")
      Promise.resolve(fetchStripeGimnasio(token))
        .then((r) => setSinStripe(Boolean(r) && r.estado !== "CONECTADA" && r.configurado))
        .catch(() => undefined);
    if (user.rol !== "OPERADOR")
      Promise.resolve(fetchDisputasAbiertas(token))
        .then((r) => setDisputas(Array.isArray(r) ? r : []))
        .catch(() => undefined);
    if (user.rol !== "OPERADOR")
      Promise.resolve(fetchReembolsosAutomaticos(token))
        .then((r) => setReembolsos(Array.isArray(r) ? r : []))
        .catch(() => undefined);
  }, [token, user.rol]);

  const vigentes = (datos?.clases ?? []).filter((c) => c.estado !== "CANCELADA");
  const reservaciones = vigentes.reduce((n, c) => n + (c.reservaciones?.length ?? 0), 0);
  const ocupados = vigentes.reduce((n, c) => n + c.ocupados, 0);
  const cupo = vigentes.reduce((n, c) => n + c.cupo, 0);

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Día" className="flex gap-1">
            <Button type="button" size="barra" variant={dia === undefined ? "primary" : "secondary"} aria-pressed={dia === undefined} onClick={() => setDia(undefined)}>
              Hoy
            </Button>
            <Button type="button" size="barra" variant={dia !== undefined ? "primary" : "secondary"} aria-pressed={dia !== undefined} onClick={() => setDia(sumarDias(datos.hoy, -1))}>
              Ayer
            </Button>
          </div>
          <p className={TEXTO_SUAVE}>{fechaLarga(datos.desde)}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="secondary" size="barra" onClick={() => setReservando("nueva")}>
            Reservar clase
          </Button>
          <Button size="barra" onClick={() => setRegistrando(true)}>
            Registrar compra
          </Button>
        </div>
      </div>
      {sinStripe && (
        <Card padding={16} className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold text-admin-ink">Conecta Stripe para cobrar con tarjeta</span>
            <span className={`block ${TEXTO_SUAVE}`}>Mientras tanto, tus socios solo ven los paquetes de efectivo.</span>
          </span>
          <Button variant="secondary" size="barra" onClick={() => router.push("/dashboard/gimnasio/ajustes/pagos")}>
            Conectar Stripe
          </Button>
        </Card>
      )}
      {disputas.length > 0 && (
        <Card padding={16} className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold text-admin-ink">
              {disputas.length} {disputas.length === 1 ? "pago en disputa" : "pagos en disputa"}
            </span>
            {disputas.slice(0, 5).map((d) => (
              <span key={d.id} className={`block ${TEXTO_SUAVE}`}>
                {d.socio} · {d.paquete} · ${d.precio}
              </span>
            ))}
            <span className={`block ${TEXTO_SUAVE}`}>No se anuló nada automáticamente.</span>
          </span>
          <Button variant="secondary" size="barra" onClick={() => router.push("/dashboard/gimnasio/pagos")}>
            Ver pagos
          </Button>
        </Card>
      )}
      {reembolsos.length > 0 && (
        <Card padding={16} className="flex flex-col gap-2">
          <span className="text-[15px] font-semibold text-admin-ink">
            {reembolsos.length} {reembolsos.length === 1 ? "pago reembolsado" : "pagos reembolsados"} automáticamente (últimos 30 días)
          </span>
          <ul className="flex flex-col gap-1">
            {reembolsos.slice(0, 5).map((r) => (
              <li key={r.id} className={TEXTO_SUAVE}>
                {r.socio} · {r.paquete} · ${r.precio} · {r.reembolsado ? "reembolsado" : "reembolso en curso"}. {r.mensaje}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {pendientes > 0 && (
        <Card padding={16} className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold text-admin-ink">
              {pendientes} {pendientes === 1 ? "pago pendiente" : "pagos pendientes"}
            </span>
            <span className={`block ${TEXTO_SUAVE}`}>Socios que van a pagar en recepción</span>
          </span>
          <Button variant="secondary" size="barra" onClick={() => router.push("/dashboard/gimnasio/pendientes")}>
            Ver pendientes
          </Button>
        </Card>
      )}
      {datos.clases.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-base font-bold text-admin-ink">{dia === undefined ? "Hoy no hay clases" : "Ayer no hubo clases"}</h2>
          <p className={TEXTO_SUAVE}>Aquí vas a ver las clases del día, con su instructor y sus lugares.</p>
          {user.rol !== "OPERADOR" && (
            <Button size="barra" onClick={() => router.push("/dashboard/gimnasio/clases")}>
              Agregar clase
            </Button>
          )}
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
            <Resumen titulo={dia === undefined ? "Clases de hoy" : "Clases de ayer"} valor={String(vigentes.length)} />
            <Resumen titulo="Reservaciones" valor={String(reservaciones)} />
            <Resumen titulo="Ocupación" valor={cupo > 0 ? `${Math.round((ocupados / cupo) * 100)} %` : "—"} ayuda={`${ocupados} de ${cupo} lugares`} />
          </div>
          <h2 className="flex items-center gap-2 text-base font-bold text-admin-ink">
            {dia === undefined ? "Clases de hoy" : "Clases de ayer"} <Badge>{datos.clases.length}</Badge>
          </h2>
          <Card padding={0} className="overflow-hidden">
            <ul className="divide-y divide-admin-border">
              {datos.clases.map((c) => (
                <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-admin-ink">
                      {c.hora} · {c.disciplina}
                    </span>
                    <span className={`block ${TEXTO_SUAVE}`}>
                      Instructor {c.instructor} · {c.ocupados} de {c.cupo} lugares
                    </span>
                    {c.reservaciones && c.reservaciones.length > 0 && (
                      <span className={`block ${TEXTO_SUAVE}`}>Reservaron: {c.reservaciones.map((r) => r.socio).join(", ")}</span>
                    )}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
                    <Badge variant={ESTADO_CLASE[c.estado].variante}>{ESTADO_CLASE[c.estado].texto}</Badge>
                    <BotonLista clase={c} />
                    {c.estado === "PROXIMA" && (
                      <Button variant="secondary" size="tabla" aria-label={`Reservar ${c.disciplina} de las ${c.hora}`} onClick={() => setReservando(c)}>
                        Reservar
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
      {reservando && (
        <ReservarClase claseInicial={reservando === "nueva" ? null : reservando} onClose={() => setReservando(null)} onReservada={() => void cargar()} />
      )}
      {registrando && <RegistrarCompra onClose={() => setRegistrando(false)} onRegistrada={() => undefined} />}
    </div>
  );
}

function Resumen({ titulo, valor, ayuda }: { titulo: string; valor: string; ayuda?: string }) {
  return (
    <Card padding={16} className="flex flex-col gap-0.5">
      <span className={TEXTO_SUAVE}>{titulo}</span>
      <span className="text-2xl font-extrabold text-admin-ink">{valor}</span>
      {ayuda && <span className={TEXTO_SUAVE}>{ayuda}</span>}
    </Card>
  );
}
