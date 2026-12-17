"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchGimnasioHoy, type ClaseGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_CLASE, fechaLarga } from "./gimnasio/modelo";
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
  const { datos, error, cargar } = useCarga(useCallback(() => fetchGimnasioHoy(token), [token]));
  const [registrando, setRegistrando] = useState(false);
  const [reservando, setReservando] = useState<ClaseGimnasio | "nueva" | null>(null);

  const vigentes = (datos?.clases ?? []).filter((c) => c.estado !== "CANCELADA");
  const reservaciones = vigentes.reduce((n, c) => n + (c.reservaciones?.length ?? 0), 0);
  const ocupados = vigentes.reduce((n, c) => n + c.ocupados, 0);
  const cupo = vigentes.reduce((n, c) => n + c.cupo, 0);

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={TEXTO_SUAVE}>{fechaLarga(datos.hoy)}</p>
        <div className="flex shrink-0 gap-2">
          <Button variant="secondary" size="barra" onClick={() => setReservando("nueva")}>
            Reservar clase
          </Button>
          <Button size="barra" onClick={() => setRegistrando(true)}>
            Registrar compra
          </Button>
        </div>
      </div>
      {datos.clases.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-base font-bold text-admin-ink">Hoy no hay clases</h2>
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
            <Resumen titulo="Clases de hoy" valor={String(vigentes.length)} />
            <Resumen titulo="Reservaciones" valor={String(reservaciones)} />
            <Resumen titulo="Ocupación" valor={cupo > 0 ? `${Math.round((ocupados / cupo) * 100)} %` : "—"} ayuda={`${ocupados} de ${cupo} lugares`} />
          </div>
          <h2 className="flex items-center gap-2 text-base font-bold text-admin-ink">
            Clases de hoy <Badge>{datos.clases.length}</Badge>
          </h2>
          <Card padding={0} className="overflow-hidden">
            <ul className="divide-y divide-admin-border">
              {datos.clases.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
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
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge variant={ESTADO_CLASE[c.estado].variante}>{ESTADO_CLASE[c.estado].texto}</Badge>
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
