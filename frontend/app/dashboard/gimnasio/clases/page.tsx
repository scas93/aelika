"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { fetchClasesGimnasio, fetchDisciplinas, type ClaseGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { useEsMovil } from "@/lib/use-es-movil";
import { ESTADO_CLASE, diaCorto, diaYMes, fechaLarga, sumarDias } from "../modelo";
import { ErrorBanner, Pill, SoloRoles, useCarga } from "../ui";
import FormaClase from "./forma-clase";

export default function ClasesPage() {
  return (
    <SoloRoles roles={["GERENTE", "DUENO"]}>
      <Clases />
    </SoloRoles>
  );
}

const editable = (c: ClaseGimnasio) => c.estado === "PROXIMA" || c.estado === "LLENA";

function Clases() {
  const { token } = useSession();
  const esMovil = useEsMovil();
  // undefined = la semana que empieza hoy (la fecha la da la API, en hora de Ciudad de México).
  const [desde, setDesde] = useState<string | undefined>(undefined);
  const [dia, setDia] = useState<string | null>(null);
  const { datos, error, cargar } = useCarga(useCallback(() => fetchClasesGimnasio(token, desde), [token, desde]));
  const disciplinas = useCarga(useCallback(() => fetchDisciplinas(token), [token]));
  const [forma, setForma] = useState<ClaseGimnasio | "nueva" | null>(null);

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className="gym-sub">Cargando...</p>;

  const semana = Array.from({ length: 7 }, (_, i) => sumarDias(datos.desde, i));
  const elegido = dia && semana.includes(dia) ? dia : semana[0];
  const delDia = datos.clases.filter((c) => c.fecha === elegido);
  const irA = (dias: number) => {
    setDesde(sumarDias(datos.desde, dias));
    setDia(null);
  };

  const estado = (c: ClaseGimnasio) => <Pill color={ESTADO_CLASE[c.estado].color}>{ESTADO_CLASE[c.estado].texto}</Pill>;
  const accion = (c: ClaseGimnasio) =>
    editable(c) && (
      <button type="button" className="gym-btn gym-btn--sec gym-btn--sm" aria-label={`Editar ${c.disciplina} de las ${c.hora}`} onClick={() => setForma(c)}>
        Editar
      </button>
    );

  return (
    <>
      <div className="gym-fila">
        <Link className="gym-link" href="/dashboard/gimnasio/disciplinas">
          Administrar disciplinas
        </Link>
        <button type="button" className="gym-btn" onClick={() => setForma("nueva")}>
          Nueva clase
        </button>
      </div>

      {datos.cargadasHasta ? (
        <p className="gym-sub">Clases cargadas hasta el {diaYMes(datos.cargadasHasta)}</p>
      ) : (
        <p className="gym-banner" role="status">
          <b>No hay clases por venir</b>
          <span>Carga más con «Nueva clase».</span>
        </p>
      )}

      <div className="gym-semana">
        <button type="button" className="gym-icono" aria-label="Semana anterior" onClick={() => irA(-7)}>
          <IconChevronLeft size={18} />
        </button>
        <div className="gym-dias">
          {semana.map((f) => (
            <button key={f} type="button" className="gym-dia" aria-pressed={f === elegido} aria-label={fechaLarga(f)} onClick={() => setDia(f)}>
              {f === datos.hoy ? "Hoy" : diaCorto(f)}
              <b>{Number(f.slice(8))}</b>
            </button>
          ))}
        </div>
        <button type="button" className="gym-icono" aria-label="Semana siguiente" onClick={() => irA(7)}>
          <IconChevronRight size={18} />
        </button>
      </div>
      <p className="gym-sub">{fechaLarga(elegido)}</p>
      <ErrorBanner texto={error} />

      {delDia.length === 0 ? (
        <div className="gym-vacio">
          <h2>No hay clases este día</h2>
          <p>Agrega una clase suelta o una que se repita cada semana.</p>
        </div>
      ) : esMovil ? (
        <ul className="gym-lista">
          {delDia.map((c) => (
            <li key={c.id}>
              <span>
                <b>
                  {c.hora} · {c.disciplina}
                </b>
                <small>
                  Instructor {c.instructor} · {c.ocupados} de {c.cupo}
                </small>
                {estado(c)}
              </span>
              {accion(c)}
            </li>
          ))}
        </ul>
      ) : (
        <div className="gym-tablewrap">
          <table className="gym-table">
            <thead>
              <tr>
                <th>Hora</th><th>Clase</th><th>Instructor</th><th>Lugares</th><th>Estado</th><th />
              </tr>
            </thead>
            <tbody>
              {delDia.map((c) => (
                <tr key={c.id}>
                  <td className="num">
                    {c.hora} a {c.horaFin}
                  </td>
                  <td>
                    <b>{c.disciplina}</b>
                    {c.serie && <small>Se repite</small>}
                  </td>
                  <td>{c.instructor}</td>
                  <td className="num">
                    {c.ocupados} de {c.cupo}
                  </td>
                  <td>{estado(c)}</td>
                  <td>{accion(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {forma && disciplinas.datos && (
        <FormaClase
          clase={forma === "nueva" ? null : forma}
          fechaInicial={elegido < datos.hoy ? datos.hoy : elegido}
          disciplinas={disciplinas.datos}
          onClose={() => setForma(null)}
          onListo={async () => {
            setForma(null);
            await cargar();
          }}
        />
      )}
    </>
  );
}
