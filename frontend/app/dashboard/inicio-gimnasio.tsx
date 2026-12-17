"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchGimnasioHoy } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_CLASE, fechaLarga } from "./gimnasio/modelo";
import { ErrorBanner, TEXTO_SUAVE, useCarga } from "./gimnasio/ui";
import Badge from "./_components/Badge";
import Button from "./_components/Button";
import Card from "./_components/Card";
import RegistrarCompra from "./gimnasio/socios/registrar-compra";

/** «Hoy» de un gimnasio: las clases del día, de solo lectura, para los 3 roles. */
export default function InicioGimnasio() {
  const { token, user } = useSession();
  const router = useRouter();
  const { datos, error } = useCarga(useCallback(() => fetchGimnasioHoy(token), [token]));
  const [registrando, setRegistrando] = useState(false);

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className={TEXTO_SUAVE}>{fechaLarga(datos.hoy)}</p>
        <Button size="barra" className="shrink-0" onClick={() => setRegistrando(true)}>
          Registrar compra
        </Button>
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
                  </span>
                  <Badge variant={ESTADO_CLASE[c.estado].variante}>{ESTADO_CLASE[c.estado].texto}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
      {registrando && <RegistrarCompra onClose={() => setRegistrando(false)} onRegistrada={() => undefined} />}
    </div>
  );
}
