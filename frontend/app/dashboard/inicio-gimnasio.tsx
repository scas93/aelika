"use client";

import { useCallback } from "react";
import Link from "next/link";
import { fetchGimnasioHoy } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_CLASE, fechaLarga } from "./gimnasio/modelo";
import { ErrorBanner, Pill, useCarga } from "./gimnasio/ui";

/** «Hoy» de un gimnasio: las clases del día, de solo lectura, para los 3 roles. */
export default function InicioGimnasio() {
  const { token, user } = useSession();
  const { datos, error } = useCarga(useCallback(() => fetchGimnasioHoy(token), [token]));

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className="gym-sub">Cargando...</p>;
  return (
    <>
      <p className="gym-sub">{fechaLarga(datos.hoy)}</p>
      {datos.clases.length === 0 ? (
        <div className="gym-vacio">
          <h2>Hoy no hay clases</h2>
          <p>Aquí vas a ver las clases del día, con su instructor y sus lugares.</p>
          {user.rol !== "OPERADOR" && (
            <Link className="gym-btn" href="/dashboard/gimnasio/clases">
              Agregar clase
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="gym-fila">
            <h2>
              <b>Clases de hoy</b> <Pill>{datos.clases.length}</Pill>
            </h2>
          </div>
          <ul className="gym-lista">
            {datos.clases.map((c) => (
              <li key={c.id}>
                <span>
                  <b>
                    {c.hora} · {c.disciplina}
                  </b>
                  <small>
                    Instructor {c.instructor} · {c.ocupados} de {c.cupo} lugares
                  </small>
                </span>
                <Pill color={ESTADO_CLASE[c.estado].color}>{ESTADO_CLASE[c.estado].texto}</Pill>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
