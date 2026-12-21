"use client";

import { useEffect, useMemo, useState } from "react";
import {
  confirmarSolicitud,
  fetchPaquetesVendibles,
  fetchSocios,
  fetchSolicitudes,
  registrarCompra,
  type DatosCompra,
  type PaqueteVendible,
  type SocioEnLista,
  type SocioGimnasio,
  type SolicitudPanel,
} from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { avisarPendientes } from "../pendientes-aviso";
import { MSG_TELEFONO, clasesTexto, dinero, fechaConAnio, telefonoBonito, telefonoGimnasio } from "../modelo";
import { Campo, ErrorBanner, Nota, TEXTO_SUAVE, mensajeDe, useCarga } from "../ui";
import Button from "../../_components/Button";
import SidePanel from "../../_components/SidePanel";

type Origen = "existente" | "nuevo";

const nuevaLlave = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Registrar una compra en recepción: socio (existente o nuevo), paquete y «Confirmar pago recibido». No se captura el método de
 * pago. El intento lleva una llave que se conserva si se vuelve a tocar el botón (doble toque o reintento tras un error) y cambia
 * si cambia el socio o el paquete: así dos toques son una sola compra y una segunda compra intencional es otra.
 */
export default function RegistrarCompra({
  socioInicial,
  onClose,
  onRegistrada,
}: {
  /** Desde el detalle de un socio ya viene elegido. */
  socioInicial?: SocioGimnasio | null;
  onClose: () => void;
  /** Se llama al registrar (la pantalla de abajo recarga sus datos). */
  onRegistrada: () => void;
}) {
  const { token } = useSession();
  const { datos: paquetes, error: errorPaquetes } = useCarga(useMemo(() => () => fetchPaquetesVendibles(token), [token]));
  const [origen, setOrigen] = useState<Origen>("existente");
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<SocioEnLista[] | null>(null);
  const [elegido, setElegido] = useState<SocioGimnasio | null>(socioInicial ?? null);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [paqueteId, setPaqueteId] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<{ enCola: boolean; socio: string; paquete: string; empiezaComoMaximoEl: string | null; reutilizada: boolean } | null>(null);

  // Lo que el socio elegido pidió en la tienda y aún no paga. `vuelta` la relee tras un error (pudo cambiar).
  const socioId = origen === "existente" ? (elegido?.id ?? null) : null;
  const [vuelta, setVuelta] = useState(0);
  const [hallada, setHallada] = useState<SolicitudPanel | null>(null);
  useEffect(() => {
    if (!socioId) return;
    let vivo = true;
    Promise.resolve(fetchSolicitudes(token, socioId))
      .then((r) => vivo && setHallada(r?.[0] ?? null))
      .catch(() => vivo && setHallada(null));
    return () => {
      vivo = false;
    };
  }, [token, socioId, vuelta]);
  const solicitud = hallada && hallada.socio.id === socioId ? hallada : null;

  // Misma llave mientras no cambie lo que se está vendiendo.
  const firma = `${origen}|${elegido?.id ?? ""}|${origen === "nuevo" ? telefonoGimnasio(telefono) ?? telefono : ""}|${paqueteId ?? ""}`;
  const [llave, setLlave] = useState(() => ({ firma, valor: nuevaLlave() }));
  if (llave.firma !== firma) setLlave({ firma, valor: nuevaLlave() });

  useEffect(() => {
    if (socioInicial || origen !== "existente" || !busqueda.trim()) {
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
  }, [busqueda, origen, socioInicial, token]);

  const elegidoDeLista = paquetes?.find((p) => p.id === paqueteId) ?? null;
  // El mismo paquete que pidió se cobra al precio que vio.
  const paquete = elegidoDeLista && solicitud?.paqueteId === elegidoDeLista.id ? { ...elegidoDeLista, precio: solicitud.precio } : elegidoDeLista;
  const diez = telefonoGimnasio(telefono);
  const errores = {
    socio: origen === "existente" && !elegido ? "Elige al socio." : undefined,
    nombre: origen === "nuevo" && !nombre.trim() ? "Escribe el nombre del socio." : undefined,
    telefono: origen === "nuevo" && !diez ? MSG_TELEFONO : undefined,
    paquete: !paquete ? "Elige el paquete." : undefined,
  };
  const hayErrores = Object.values(errores).some(Boolean);

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setIntento(true);
    if (hayErrores) return;
    setEnviando(true);
    setError(null);
    const base = { paqueteId: paquete!.id, llave: llave.valor, ...(solicitud ? { solicitudId: solicitud.id } : {}) };
    const cuerpo: DatosCompra = origen === "existente" ? { ...base, socioId: elegido!.id } : { ...base, socio: { nombre: nombre.trim(), telefono: diez! } };
    try {
      const r = await registrarCompra(token, cuerpo);
      setHecho({ enCola: r.enCola, socio: r.socio.nombre, paquete: r.compra.paquete, empiezaComoMaximoEl: r.compra.empiezaComoMaximoEl, reutilizada: r.reutilizada });
      avisarPendientes();
      onRegistrada();
    } catch (err) {
      setError(mensajeDe(err, "No se pudo registrar la compra"));
      setVuelta((n) => n + 1);
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarPendiente(s: SolicitudPanel) {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await confirmarSolicitud(token, s.id);
      setHecho({
        enCola: r.compra.estado === "EN_COLA",
        socio: r.socio.nombre,
        paquete: r.compra.paquete,
        empiezaComoMaximoEl: r.compra.empiezaComoMaximoEl,
        reutilizada: false,
      });
      avisarPendientes();
      onRegistrada();
    } catch (err) {
      setError(mensajeDe(err, "No se pudo confirmar el pago"));
      setVuelta((n) => n + 1);
    } finally {
      setEnviando(false);
    }
  }

  const mostrar = intento;
  return (
    <SidePanel
      open
      title="Registrar compra"
      onClose={onClose}
      footer={
        hecho ? (
          <Button onClick={onClose}>Listo</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" form="forma-compra" disabled={enviando}>
              Confirmar pago recibido
            </Button>
          </>
        )
      }
    >
      {hecho ? (
        <div className="flex flex-col gap-3">
          <Nota titulo={hecho.enCola ? "Compra registrada en la cola" : "Compra registrada"}>
            {hecho.paquete} de {hecho.socio}.{" "}
            {hecho.enCola
              ? `Empieza como máximo el ${fechaConAnio(hecho.empiezaComoMaximoEl!)} o antes si se agotan las clases del paquete activo.`
              : "Ya está activo, hoy es su primer día."}
            {hecho.reutilizada && " Este intento ya estaba registrado: no se creó otra compra."}
          </Nota>
        </div>
      ) : (
        <form id="forma-compra" onSubmit={confirmar} noValidate className="flex flex-col gap-4">
          {socioInicial ? (
            <div>
              <span className="text-sm font-semibold text-admin-ink">Socio</span>
              <p className="text-sm text-admin-ink">
                {socioInicial.nombre} · <span className={TEXTO_SUAVE}>{telefonoBonito(socioInicial.telefono)}</span>
              </p>
            </div>
          ) : (
            <>
              <div role="group" aria-label="Socio" className="flex gap-2">
                {(["existente", "nuevo"] as const).map((o) => (
                  <Button key={o} type="button" variant={origen === o ? "primary" : "secondary"} aria-pressed={origen === o} onClick={() => setOrigen(o)}>
                    {o === "existente" ? "Socio existente" : "Socio nuevo"}
                  </Button>
                ))}
              </div>
              {origen === "existente" ? (
                <Campo etiqueta="Buscar socio" ayuda="Por nombre o teléfono." error={mostrar ? errores.socio : undefined}>
                  <input className="admin-input" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Nombre o teléfono" />
                </Campo>
              ) : (
                <>
                  <Campo etiqueta="Nombre" error={mostrar ? errores.nombre : undefined}>
                    <input className="admin-input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre completo" maxLength={120} />
                  </Campo>
                  <Campo etiqueta="Teléfono" ayuda="10 dígitos. Puedes escribir +52 al inicio." error={mostrar ? errores.telefono : undefined}>
                    <input className="admin-input" value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" placeholder="55 1234 5678" />
                  </Campo>
                </>
              )}
              {origen === "existente" && elegido && (
                <p className="text-sm text-admin-ink">
                  Socio elegido: <span className="font-semibold">{elegido.nombre}</span> · {telefonoBonito(elegido.telefono)}
                </p>
              )}
              {origen === "existente" && resultados && (
                <ul className="flex flex-col gap-1">
                  {resultados.length === 0 && <li className={TEXTO_SUAVE}>No hay socios con esa búsqueda.</li>}
                  {resultados.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setElegido({ id: s.id, nombre: s.nombre, telefono: s.telefono });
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

          {solicitud && (
            <Nota titulo={`${solicitud.socio.nombre} tiene una solicitud pendiente`}>
              Pidió {solicitud.paquete}, {dinero(solicitud.precio)}, y debe pagarlo antes del {fechaConAnio(solicitud.pagarAntesDel)}. Si
              registras otro paquete, esa solicitud se descarta.
              {solicitud.impedimento ? (
                <span className="mt-1 block">{solicitud.impedimento}</span>
              ) : (
                <span className="mt-2 block">
                  <Button type="button" size="barra" disabled={enviando} onClick={() => void confirmarPendiente(solicitud)}>
                    Confirmar esta solicitud
                  </Button>
                </span>
              )}
            </Nota>
          )}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-admin-ink">Paquete</legend>
            {!paquetes ? (
              <span className={TEXTO_SUAVE}>{errorPaquetes ?? "Cargando..."}</span>
            ) : paquetes.length === 0 ? (
              <span className={TEXTO_SUAVE}>No hay paquetes que se puedan vender en recepción. Un Gerente o Admin debe crear uno que acepte efectivo.</span>
            ) : (
              paquetes.map((p: PaqueteVendible) => (
                <label key={p.id} className="flex cursor-pointer items-start gap-2 rounded-[var(--radius-admin-control)] border border-admin-border px-3 py-2 text-sm">
                  <input type="radio" name="paquete" className="mt-1" checked={paqueteId === p.id} onChange={() => setPaqueteId(p.id)} />
                  <span className="flex-1">
                    <span className="block font-semibold text-admin-ink">{p.nombre}</span>
                    <span className={TEXTO_SUAVE}>
                      {clasesTexto(p.clases)} · {p.vigenciaDias} días
                    </span>
                  </span>
                  <span className="font-semibold text-admin-ink">{dinero(solicitud?.paqueteId === p.id ? solicitud.precio : p.precio)}</span>
                </label>
              ))
            )}
            {mostrar && errores.paquete && <span className="text-sm text-red-600">{errores.paquete}</span>}
          </fieldset>

          {paquete && (
            <Nota titulo="Antes de confirmar">
              {origen === "nuevo" && diez ? `${nombre.trim() || "El socio nuevo"} (${telefonoBonito(diez)}) paga ` : `${elegido?.nombre ?? "El socio"} paga `}
              {dinero(paquete.precio)} en efectivo por {paquete.nombre}. Si ya tiene un paquete activo, este queda en cola y empieza al terminar el otro.
            </Nota>
          )}
          <ErrorBanner texto={error} />
        </form>
      )}
    </SidePanel>
  );
}
