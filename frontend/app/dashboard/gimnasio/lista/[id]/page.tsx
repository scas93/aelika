"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  cerrarListaDeClase,
  fetchListaDeClase,
  marcarAsistencia,
  quitarDeLista,
  reabrirListaDeClase,
  type Asistencia,
  type PersonaDeLista,
} from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_LISTA, fechaLarga } from "../../modelo";
import { ENLACE, ErrorBanner, Nota, TEXTO_SUAVE, mensajeDe, useCarga } from "../../ui";
import Badge from "../../../_components/Badge";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";
import Modal from "../../../_components/Modal";
import Table from "../../../_components/Table";
import RegistrarCompra from "../../socios/registrar-compra";
import AgregarPersona from "./agregar-persona";

const iniciales = (nombre: string) =>
  nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

const horaDeCierre = (iso: string) =>
  new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

const personas = (n: number) => `${n} ${n === 1 ? "persona" : "personas"}`;

/** Pase de lista de una clase: marcar Asistió / No asistió, agregar a quien llegó sin reservar, cerrar y reabrir. */
export default function ListaPage() {
  const { id } = useParams<{ id: string }>();
  const { token, user } = useSession();
  const { datos, error, cargar } = useCarga(useCallback(() => fetchListaDeClase(token, id), [token, id]));
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [agregando, setAgregando] = useState(false);
  const [comprando, setComprando] = useState(false);
  const [cerrando, setCerrando] = useState(false);

  const volver = user.rol === "OPERADOR" ? { href: "/dashboard", texto: "Volver a Hoy" } : { href: "/dashboard/gimnasio/clases", texto: "Volver a Clases" };

  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  const { clase, conteo, estado } = datos;
  const abierta = estado === "ABIERTA";
  const cerrada = estado === "CERRADA";

  async function accion(clave: string, hacer: () => Promise<unknown>) {
    if (ocupado) return;
    setOcupado(clave);
    setErrorAccion(null);
    try {
      await hacer();
    } catch (err) {
      setErrorAccion(mensajeDe(err, "No se pudo completar la acción"));
    } finally {
      setOcupado(null);
      await cargar();
    }
  }

  // Tocar la marca activa la quita (queda sin marcar).
  const marcar = (p: PersonaDeLista, valor: Asistencia) =>
    accion(p.id, () => marcarAsistencia(token, p.id, p.asistencia === valor ? null : valor));

  const OPCIONES: { valor: Asistencia; texto: string }[] = [
    { valor: "ASISTIO", texto: "Asistió" },
    { valor: "NO_ASISTIO", texto: "No asistió" },
  ];

  const estadoPersona = (p: PersonaDeLista) =>
    p.asistencia === "ASISTIO" ? (
      <Badge variant="exito">Asistió</Badge>
    ) : p.asistencia === "NO_ASISTIO" ? (
      <Badge variant="neutro">No asistió</Badge>
    ) : (
      <Badge variant="advertencia">Sin marcar</Badge>
    );

  const control = (p: PersonaDeLista) =>
    cerrada ? null : (
      <span className="flex flex-wrap items-center justify-end gap-1.5" role="group" aria-label={`Asistencia de ${p.nombre}`}>
        {OPCIONES.map((o) => (
          <Button
            key={o.valor}
            type="button"
            size="tabla"
            variant={p.asistencia === o.valor ? "primary" : "secondary"}
            aria-pressed={p.asistencia === o.valor}
            aria-label={`${o.texto}: ${p.nombre}`}
            disabled={!abierta || ocupado !== null}
            onClick={() => void marcar(p, o.valor)}
          >
            {o.texto}
          </Button>
        ))}
        {abierta && p.agregadaEnRecepcion && (
          <Button type="button" size="tabla" variant="secondary" aria-label={`Quitar a ${p.nombre}`} disabled={ocupado !== null} onClick={() => void accion(p.id, () => quitarDeLista(token, p.id))}>
            Quitar
          </Button>
        )}
      </span>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link className={ENLACE} href={volver.href}>
          {volver.texto}
        </Link>
        {(abierta || cerrada) && <Badge variant={ESTADO_LISTA[estado === "CERRADA" ? "CERRADA" : "ABIERTA"].variante}>{ESTADO_LISTA[estado === "CERRADA" ? "CERRADA" : "ABIERTA"].texto}</Badge>}
      </div>

      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-bold text-admin-ink">
          {clase.disciplina} · {clase.hora}
        </h2>
        <p className={TEXTO_SUAVE}>
          {fechaLarga(clase.fecha)} · {clase.hora} a {clase.horaFin} · Instructor {clase.instructor}
        </p>
      </div>

      {cerrada && (
        <Nota titulo={datos.cerradaA ? `Lista cerrada a las ${horaDeCierre(datos.cerradaA)}` : "Lista cerrada"}>
          {conteo.asistieron === 1 ? "1 persona asistió" : `${personas(conteo.asistieron)} asistieron`} y {conteo.noAsistieron} no {conteo.noAsistieron === 1 ? "asistió" : "asistieron"}. Guardamos tu lista.
        </Nota>
      )}
      {estado === "NO_ABIERTA" && <Nota titulo="La lista todavía no está abierta">Se abre 1 hora antes de que empiece la clase.</Nota>}
      {abierta && <p className={TEXTO_SUAVE}>Marca Asistió o No asistió. Al cerrar la lista, quien no marques queda como No asistió.</p>}
      {cerrada && <p className={TEXTO_SUAVE}>Esta lista ya está cerrada.</p>}
      <ErrorBanner texto={errorAccion} />

      <div className="flex flex-wrap items-start gap-4">
        <Card className="flex min-w-0 flex-1 basis-[28rem] flex-col gap-3">
          <p className="text-sm font-semibold text-admin-ink">
            Marcadas {conteo.total - conteo.sinMarcar} de {conteo.total}
          </p>
          {datos.personas.length === 0 ? (
            <p className={TEXTO_SUAVE}>Nadie tiene lugar en esta clase todavía.</p>
          ) : (
            <Table
              data={datos.personas}
              rowKey={(p) => p.id}
              columns={[
                {
                  key: "nombre",
                  header: "Nombre",
                  movil: true,
                  render: (p) => (
                    <span className="flex items-center gap-3">
                      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-admin-bg text-xs font-bold text-admin-ink">
                        {iniciales(p.nombre)}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold">{p.nombre}</span>
                        <span className={`block ${TEXTO_SUAVE}`}>
                          {p.paquete}
                          {p.agregadaEnRecepcion && " · Agregada en recepción"}
                        </span>
                        <span className="mt-1 block md:hidden">{estadoPersona(p)}</span>
                      </span>
                    </span>
                  ),
                },
                { key: "estado", header: "Estado", render: estadoPersona },
                { key: "asistencia", header: cerrada ? "" : "Asistencia", movil: true, align: "right", render: control },
              ]}
            />
          )}
        </Card>

        <Card className="flex min-w-60 flex-1 basis-60 flex-col gap-3 md:max-w-xs">
          <h3 className="text-base font-bold text-admin-ink">Resumen</h3>
          <dl className="flex flex-col gap-1 text-sm text-admin-ink">
            <Fila k="Lugares" v={`${clase.ocupados} de ${clase.cupo}`} />
            <Fila k="Asistieron" v={String(conteo.asistieron)} />
            <Fila k={cerrada ? "No asistieron" : "No asistió"} v={String(conteo.noAsistieron)} />
            {!cerrada && <Fila k="Sin marcar" v={String(conteo.sinMarcar)} />}
          </dl>
          <div className="flex flex-col gap-2">
            {abierta && (
              <>
                <Button type="button" onClick={() => setCerrando(true)} disabled={ocupado !== null}>
                  Cerrar lista
                </Button>
                <Button type="button" variant="secondary" onClick={() => setAgregando(true)}>
                  Agregar persona
                </Button>
              </>
            )}
            {cerrada && (
              <Button type="button" onClick={() => void accion("reabrir", () => reabrirListaDeClase(token, id))} disabled={ocupado !== null}>
                Reabrir lista
              </Button>
            )}
            {user.rol !== "OPERADOR" && (
              <Link className="inline-flex h-barra items-center justify-center rounded-[var(--radius-admin-control)] border border-admin-border bg-white px-4 text-sm font-medium text-admin-ink hover:bg-admin-bg" href="/dashboard/gimnasio/clases">
                Editar clase
              </Link>
            )}
          </div>
        </Card>
      </div>

      {cerrando && (
        <Modal
          open
          onClose={() => setCerrando(false)}
          title="¿Cerrar la lista?"
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setCerrando(false)}>
                Seguir marcando
              </Button>
              <Button
                type="button"
                onClick={async () => {
                  setCerrando(false);
                  await accion("cerrar", () => cerrarListaDeClase(token, id));
                }}
              >
                Cerrar lista
              </Button>
            </>
          }
        >
          <p className="text-sm text-admin-ink">
            {conteo.sinMarcar === 0
              ? "Todas las personas tienen su asistencia marcada. "
              : `${personas(conteo.sinMarcar)} sin marcar ${conteo.sinMarcar === 1 ? "quedará" : "quedarán"} como No asistió. `}
            Podrás reabrir la lista si te equivocas.
          </p>
        </Modal>
      )}
      {agregando && (
        <AgregarPersona
          claseId={id}
          onClose={() => setAgregando(false)}
          onAgregada={() => void cargar()}
          onRegistrarCompra={() => {
            setAgregando(false);
            setComprando(true);
          }}
        />
      )}
      {comprando && <RegistrarCompra onClose={() => setComprando(false)} onRegistrada={() => undefined} />}
    </div>
  );
}

function Fila({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-admin-ink-soft">{k}</dt>
      <dd className="font-semibold">{v}</dd>
    </div>
  );
}
