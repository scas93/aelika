"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchAgendaGimnasio, fetchSocios, reservarClase, type AgendaGimnasio, type ClaseGimnasio, type SocioEnLista, type SocioGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_CLASE, diaCorto, fechaLarga, restantesTexto, sumarDias, telefonoBonito } from "../modelo";
import { Campo, ErrorBanner, Nota, TEXTO_SUAVE, mensajeDe } from "../ui";
import Badge from "../../_components/Badge";
import Button from "../../_components/Button";
import SidePanel from "../../_components/SidePanel";

const nuevaLlave = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Reservar por un socio. Se abre desde la ficha del socio (el socio ya viene elegido), desde «Hoy» o desde una clase (la clase ya
 * viene elegida y se busca al socio). Solo se muestran los días que se pueden reservar (hoy y 7 más). Cada intento lleva una llave
 * que se conserva si se vuelve a tocar el botón: un doble toque es una sola reservación. Si la clase se llena mientras tanto, la
 * API lo dice («Esta clase se acaba de llenar»), la lista se actualiza y el saldo no cambia.
 */
export default function ReservarClase({
  socioInicial,
  claseInicial,
  onClose,
  onReservada,
}: {
  socioInicial?: SocioGimnasio | null;
  claseInicial?: Pick<ClaseGimnasio, "id" | "fecha"> | null;
  onClose: () => void;
  onReservada: () => void;
}) {
  const { token } = useSession();
  const [socio, setSocio] = useState<SocioGimnasio | null>(socioInicial ?? null);
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<SocioEnLista[] | null>(null);
  const [agenda, setAgenda] = useState<AgendaGimnasio | null>(null);
  const [errorAgenda, setErrorAgenda] = useState<string | null>(null);
  const [dia, setDia] = useState<string | null>(claseInicial?.fecha ?? null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);
  const llaves = useRef(new Map<string, string>());

  const cargar = useCallback(
    () =>
      fetchAgendaGimnasio(token, socio?.id)
        .then((a) => {
          setAgenda(a);
          setErrorAgenda(null);
        })
        .catch((err) => setErrorAgenda(mensajeDe(err, "No se pudo cargar la agenda"))),
    [token, socio?.id],
  );
  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (socioInicial || socio || !busqueda.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sin texto no hay resultados que mostrar
      setResultados(null);
      return;
    }
    const t = setTimeout(() => {
      fetchSocios(token, { q: busqueda })
        .then((r) => setResultados(r.socios))
        .catch(() => setResultados([]));
    }, 250);
    return () => clearTimeout(t);
  }, [busqueda, socio, socioInicial, token]);

  const dias = agenda ? Array.from({ length: 8 }, (_, i) => sumarDias(agenda.hoy, i)).filter((d) => d <= agenda.hasta) : [];
  const elegido = dia && dias.includes(dia) ? dia : (dias[0] ?? null);
  const clases = (agenda?.clases ?? []).filter((c) => (claseInicial ? c.id === claseInicial.id : c.fecha === elegido));

  async function reservar(c: ClaseGimnasio) {
    if (!socio || enviando) return;
    const clave = `${socio.id}|${c.id}`;
    const llave = llaves.current.get(clave) ?? nuevaLlave();
    llaves.current.set(clave, llave);
    setEnviando(c.id);
    setError(null);
    setHecha(null);
    try {
      const r = await reservarClase(token, { socioId: socio.id, claseId: c.id, llave });
      llaves.current.delete(clave);
      const saldo = r.reservacion.clasesRestantes === null ? "Paquete ilimitado." : `Le quedan: ${restantesTexto(r.reservacion.clasesRestantes).toLowerCase()}.`;
      setHecha(`${socio.nombre} quedó en ${c.disciplina} el ${fechaLarga(c.fecha).toLowerCase()} a las ${c.hora}. ${saldo}`);
      onReservada();
    } catch (err) {
      // Una respuesta de la API (la clase se llenó, ya la tenía…) cierra el intento; un corte de red lo conserva para reintentar.
      if (err instanceof ApiError) llaves.current.delete(clave);
      setError(mensajeDe(err, "No se pudo reservar la clase"));
    } finally {
      setEnviando(null);
      await cargar();
    }
  }

  return (
    <SidePanel open title="Reservar clase" onClose={onClose} footer={<Button onClick={onClose}>{hecha ? "Listo" : "Cerrar"}</Button>}>
      <div className="flex flex-col gap-4">
        {socioInicial ? (
          <div>
            <span className="text-sm font-semibold text-admin-ink">Socio</span>
            <p className="text-sm text-admin-ink">
              {socioInicial.nombre} · <span className={TEXTO_SUAVE}>{telefonoBonito(socioInicial.telefono)}</span>
            </p>
          </div>
        ) : socio ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-admin-ink">
              Socio: <span className="font-semibold">{socio.nombre}</span> · {telefonoBonito(socio.telefono)}
            </p>
            <Button type="button" variant="secondary" size="tabla" onClick={() => setSocio(null)}>
              Cambiar
            </Button>
          </div>
        ) : (
          <>
            <Campo etiqueta="Buscar socio" ayuda="Por nombre o teléfono.">
              <input className="admin-input" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Nombre o teléfono" />
            </Campo>
            {resultados && (
              <ul className="flex flex-col gap-1">
                {resultados.length === 0 && <li className={TEXTO_SUAVE}>No hay socios con esa búsqueda.</li>}
                {resultados.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSocio({ id: s.id, nombre: s.nombre, telefono: s.telefono });
                        setBusqueda("");
                      }}
                      className="flex w-full flex-col items-start rounded-[var(--radius-admin-control)] border border-admin-border px-3 py-2 text-left text-sm hover:bg-admin-bg"
                    >
                      <span className="font-semibold text-admin-ink">{s.nombre}</span>
                      <span className={TEXTO_SUAVE}>{telefonoBonito(s.telefono)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {!agenda ? (
          errorAgenda ? <ErrorBanner texto={errorAgenda} /> : <p className={TEXTO_SUAVE}>Cargando...</p>
        ) : (
          <>
            {!claseInicial && (
              <div role="group" aria-label="Día de la clase" className="grid grid-cols-4 gap-1 sm:grid-cols-8">
                {dias.map((f) => (
                  <Button
                    key={f}
                    type="button"
                    variant={f === elegido ? "primary" : "secondary"}
                    size="barra"
                    className="min-w-0 flex-col !gap-0 !px-0 !text-xs leading-tight"
                    aria-pressed={f === elegido}
                    aria-label={fechaLarga(f)}
                    onClick={() => setDia(f)}
                  >
                    <span className="font-medium">{f === agenda.hoy ? "Hoy" : diaCorto(f)}</span>
                    <span>{Number(f.slice(8))}</span>
                  </Button>
                ))}
              </div>
            )}
            {!claseInicial && elegido && <p className={TEXTO_SUAVE}>{fechaLarga(elegido)}</p>}
            {clases.length === 0 ? (
              <p className={TEXTO_SUAVE}>{claseInicial ? "Esta clase ya no se puede reservar." : "No hay clases este día."}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {clases.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 rounded-[var(--radius-admin-control)] border border-admin-border px-3 py-2">
                    <span className="min-w-0 text-sm">
                      <span className="block font-semibold text-admin-ink">
                        {c.hora} · {c.disciplina}
                      </span>
                      <span className={`block ${TEXTO_SUAVE}`}>
                        Instructor {c.instructor} · {c.ocupados} de {c.cupo} lugares
                      </span>
                    </span>
                    {c.reservadaPorSocio ? (
                      <Badge variant="exito">Ya reservada</Badge>
                    ) : c.estado === "PROXIMA" ? (
                      <Button type="button" size="tabla" disabled={!socio || enviando !== null} onClick={() => void reservar(c)} aria-label={`Reservar ${c.disciplina} de las ${c.hora}`}>
                        Reservar
                      </Button>
                    ) : (
                      <Badge variant={ESTADO_CLASE[c.estado].variante}>{ESTADO_CLASE[c.estado].texto}</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!socio && <p className={TEXTO_SUAVE}>Elige al socio para poder reservar.</p>}
          </>
        )}
        {hecha && <Nota titulo="Reservación hecha">{hecha}</Nota>}
        <ErrorBanner texto={error} />
      </div>
    </SidePanel>
  );
}
