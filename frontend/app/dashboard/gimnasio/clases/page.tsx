"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { fetchClasesGimnasio, fetchDisciplinas, type ClaseGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_CLASE, diaCorto, diaYMes, fechaLarga, sumarDias } from "../modelo";
import { ENLACE, ErrorBanner, Nota, SoloRoles, TEXTO_SUAVE, useCarga } from "../ui";
import Badge from "../../_components/Badge";
import Button from "../../_components/Button";
import Card from "../../_components/Card";
import Table from "../../_components/Table";
import FormaClase from "./forma-clase";
import ReservarClase from "../socios/reservar-clase";
import BotonLista from "../boton-lista";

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
  // undefined = la semana que empieza hoy (la fecha la da la API, en hora de Ciudad de México).
  const [desde, setDesde] = useState<string | undefined>(undefined);
  const [dia, setDia] = useState<string | null>(null);
  const { datos, error, cargar } = useCarga(useCallback(() => fetchClasesGimnasio(token, desde), [token, desde]));
  const disciplinas = useCarga(useCallback(() => fetchDisciplinas(token), [token]));
  const [forma, setForma] = useState<ClaseGimnasio | "nueva" | null>(null);
  const [reservando, setReservando] = useState<ClaseGimnasio | null>(null);

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;

  const semana = Array.from({ length: 7 }, (_, i) => sumarDias(datos.desde, i));
  const elegido = dia && semana.includes(dia) ? dia : semana[0];
  const delDia = datos.clases.filter((c) => c.fecha === elegido);
  const irA = (dias: number) => {
    setDesde(sumarDias(datos.desde, dias));
    setDia(null);
  };

  const estado = (c: ClaseGimnasio) => (
    <span className="flex flex-wrap items-center gap-1">
      <Badge variant={ESTADO_CLASE[c.estado].variante}>{ESTADO_CLASE[c.estado].texto}</Badge>
      {c.lista === "CERRADA" && <Badge variant="exito">Lista cerrada</Badge>}
    </span>
  );
  const accion = (c: ClaseGimnasio) =>
    (editable(c) || c.lista === "ABIERTA" || c.lista === "CERRADA") && (
      <span className="flex flex-wrap justify-end gap-2">
        <BotonLista clase={c} conEstado={false} />
        {c.estado === "PROXIMA" && (
          <Button variant="secondary" size="tabla" aria-label={`Reservar ${c.disciplina} de las ${c.hora}`} onClick={() => setReservando(c)}>
            Reservar
          </Button>
        )}
        {editable(c) && (
          <Button variant="secondary" size="tabla" aria-label={`Editar ${c.disciplina} de las ${c.hora}`} onClick={() => setForma(c)}>
            Editar
          </Button>
        )}
      </span>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link className={ENLACE} href="/dashboard/gimnasio/disciplinas">
          Administrar disciplinas
        </Link>
        <Button size="barra" onClick={() => setForma("nueva")}>
          Nueva clase
        </Button>
      </div>

      {datos.cargadasHasta ? (
        <p className={TEXTO_SUAVE}>Clases cargadas hasta el {diaYMes(datos.cargadasHasta)}</p>
      ) : (
        <Nota titulo="No hay clases por venir">Carga más con «Nueva clase».</Nota>
      )}

      <div className="flex items-center gap-1">
        <Button variant="secondary" size="barra" className="!px-2" aria-label="Semana anterior" onClick={() => irA(-7)}>
          <IconChevronLeft size={16} />
        </Button>
        <div className="grid min-w-0 flex-1 grid-cols-7 gap-1">
          {semana.map((f) => (
            <Button
              key={f}
              variant={f === elegido ? "primary" : "secondary"}
              size="barra"
              className="min-w-0 flex-col !gap-0 !px-0 !text-xs leading-tight"
              aria-pressed={f === elegido}
              aria-label={fechaLarga(f)}
              onClick={() => setDia(f)}
            >
              <span className="font-medium">{f === datos.hoy ? "Hoy" : diaCorto(f)}</span>
              <span>{Number(f.slice(8))}</span>
            </Button>
          ))}
        </div>
        <Button variant="secondary" size="barra" className="!px-2" aria-label="Semana siguiente" onClick={() => irA(7)}>
          <IconChevronRight size={16} />
        </Button>
      </div>
      <p className={TEXTO_SUAVE}>{fechaLarga(elegido)}</p>
      <ErrorBanner texto={error} />

      {delDia.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-base font-bold text-admin-ink">No hay clases este día</h2>
          <p className={TEXTO_SUAVE}>Agrega una clase suelta o una que se repita cada semana.</p>
        </Card>
      ) : (
        <Table
          data={delDia}
          rowKey={(c) => c.id}
          columns={[
            { key: "hora", header: "Hora", compact: true, movil: true, render: (c) => <>{c.hora}<span className="max-md:hidden"> a {c.horaFin}</span></> },
            {
              key: "clase",
              header: "Clase",
              movil: true,
              render: (c) => (
                <>
                  <span className="block font-semibold">{c.disciplina}</span>
                  <span className={`block ${TEXTO_SUAVE}`}>
                    Instructor {c.instructor}
                    {c.serie && " · Se repite"}
                  </span>
                  <span className={`block ${TEXTO_SUAVE}`}>
                    {c.ocupados} de {c.cupo} lugares
                  </span>
                  <span className="mt-1 block md:hidden">{estado(c)}</span>
                </>
              ),
            },
            { key: "estado", header: "Estado", render: estado },
            { key: "accion", header: "", compact: true, movil: true, align: "right", render: accion },
          ]}
        />
      )}

      {reservando && <ReservarClase claseInicial={reservando} onClose={() => setReservando(null)} onReservada={() => void cargar()} />}
      {forma && disciplinas.datos && (
        <FormaClase
          clase={forma === "nueva" ? null : forma}
          fechaInicial={elegido < datos.hoy ? datos.hoy : elegido}
          disciplinas={disciplinas.datos}
          onClose={() => setForma(null)}
          onListo={async () => {
            // Primero se recarga y luego se cierra la forma: así la lista nunca se ve un instante con el instructor anterior.
            await cargar();
            setForma(null);
          }}
        />
      )}
    </div>
  );
}
