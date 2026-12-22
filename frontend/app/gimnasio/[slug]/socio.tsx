"use client";

import { useState } from "react";
import {
  api,
  faltaPara,
  fechaConAnio,
  fechaLarga,
  textoCancelacion,
  TiendaGimnasioError,
  type ClaseTienda,
  type ReservacionSocio,
  type Socio,
} from "@/lib/gimnasio-tienda-api";
import { AVISO, Atras, BOTON, BOTON_SECUNDARIO, ERROR, OpcionMenu, SUAVE, TARJETA } from "./comunes";

const SIN_PAQUETE = "Para reservar necesitas un paquete vigente. Elígelo y págalo aquí o en recepción.";
const mensajeDe = (e: unknown) => (e instanceof TiendaGimnasioError ? e.message : "Algo salió mal. Intenta de nuevo.");

const clasesDe = (n: number) => `${n} ${n === 1 ? "clase" : "clases"}`;

const ESTADO_PAQUETE: Partial<Record<Socio["estadoPaquete"], [string, string]>> = {
  ACTIVO: ["Activo", "bg-emerald-50 text-emerald-800"],
  POR_VENCER: ["Por vencer", "bg-amber-50 text-amber-900"],
  VENCIDO: ["Vencido", "bg-red-50 text-red-700"],
  SIN_CLASES: ["Sin clases", "bg-red-50 text-red-700"],
  PRUEBA: ["Prueba", "bg-sky-50 text-sky-800"],
};

function ChipEstado({ socio }: { socio: Socio }) {
  const estado = ESTADO_PAQUETE[socio.estadoPaquete];
  return estado ? <span className={`self-start rounded-full px-2 py-0.5 text-xs font-semibold ${estado[1]}`}>{estado[0]}</span> : null;
}

function TarjetaPaquete({ socio }: { socio: Socio }) {
  const p = socio.paquete;
  if (!p)
    return (
      <div className={`${TARJETA} flex flex-col gap-1`}>
        <ChipEstado socio={socio} />
        <span className="font-semibold">{socio.tuvoPaquete ? "Tu paquete venció" : "Todavía no tienes paquete"}</span>
        <span className={SUAVE}>{SIN_PAQUETE}</span>
      </div>
    );
  return (
    <div className={`${TARJETA} flex flex-col gap-1`}>
      <ChipEstado socio={socio} />
      <span className="text-sm font-semibold text-black/60">{p.nombre}</span>
      <span className="text-3xl font-extrabold">
        {p.ilimitado ? "Ilimitado" : p.clasesRestantes}
        {!p.ilimitado && <span className="text-base font-bold"> {p.clasesRestantes === 1 ? "clase disponible" : "clases disponibles"}</span>}
      </span>
      <span className={SUAVE}>Vence el {fechaConAnio(p.venceEl)}</span>
      {p.vigenciaExtendida && <span className="text-sm text-emerald-700">Se amplió porque el gimnasio canceló una clase.</span>}
      {!p.ilimitado && p.clasesRestantes === 0 && <span className={SUAVE}>Ya usaste tus clases. Compra otro paquete en recepción.</span>}
    </div>
  );
}

/** Todavía no hay avisos por WhatsApp: lo que el gimnasio canceló o movió se dice aquí, arriba de todo. */
function CambiosDelGimnasio({ socio }: { socio: Socio }) {
  const porVenir = socio.reservaciones.filter((r) => r.fecha >= socio.hoy);
  const canceladas = porVenir.filter((r) => r.estado === "CLASE_CANCELADA" || (r.estado === "CANCELADA_DEVUELTA" && r.canceladaPorElGimnasio));
  const movidas = porVenir.filter((r) => r.cambioDeHorario);
  return (
    <>
      {canceladas.map((r) => (
        <p key={r.id} role="status" className={ERROR}>
          <strong>
            El gimnasio canceló {r.estado === "CLASE_CANCELADA" ? "la clase" : "tu reservación"} de {r.disciplina}
          </strong>{" "}
          del {fechaLarga(r.fecha)} a las {r.hora}. Te devolvimos la clase. Ya está de nuevo en tu paquete.
        </p>
      ))}
      {movidas.map((r) => (
        <p key={r.id} role="status" className={AVISO}>
          <strong>El gimnasio movió la clase de {r.disciplina}:</strong> ahora es el {fechaLarga(r.fecha)} a las {r.hora}. Puedes
          cancelar sin costo.
        </p>
      ))}
    </>
  );
}

export function InicioSocio({
  socio,
  ir,
  solicitud,
}: {
  socio: Socio;
  ir: (vista: string) => void;
  /** La tarjeta de lo que pidió (pendiente o caducada), si hay. */
  solicitud?: React.ReactNode;
}) {
  const proximas = socio.reservaciones.filter((r) => r.porVenir);
  const proxima = proximas[0];
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold">Hola, {socio.nombre.split(" ")[0]}</h1>
      <CambiosDelGimnasio socio={socio} />
      {socio.pagoReembolsado && (
        <div role="status" className={AVISO}>
          <p className="font-semibold">Te reembolsamos tu pago de {socio.pagoReembolsado.paquete}</p>
          <p>{socio.pagoReembolsado.mensaje}</p>
        </div>
      )}
      {solicitud}
      {/* Sin paquete y con algo pedido, la tarjeta de lo pedido dice todo. */}
      {(socio.paquete || !socio.solicitud) && <TarjetaPaquete socio={socio} />}
      {!socio.paquete && !socio.solicitud && (
        <button type="button" className={BOTON_SECUNDARIO} onClick={() => ir("paquetes")}>
          Ver paquetes
        </button>
      )}
      {proxima && (
        <div className={`${TARJETA} flex flex-col`}>
          <span className={SUAVE}>Tu próxima clase</span>
          <span className="font-semibold">
            {proxima.disciplina} · {fechaLarga(proxima.fecha)}
          </span>
          <span className={SUAVE}>
            {proxima.hora} · Instructor {proxima.instructor}
          </span>
        </div>
      )}
      <OpcionMenu titulo="Reservar clase" detalle="Elige día, hora e instructor" onClick={() => ir("reservar")} />
      <OpcionMenu
        titulo="Mis reservaciones"
        detalle={proximas.length ? `${proximas.length} por venir` : "No tienes clases por venir"}
        onClick={() => ir("reservaciones")}
      />
      <OpcionMenu titulo="Comprar paquete" detalle="Elígelo y págalo aquí o en recepción" onClick={() => ir("paquetes")} />
      <OpcionMenu titulo="Mi paquete" detalle="Saldo, vigencia y paquete en cola" onClick={() => ir("paquete")} />
    </div>
  );
}

function DatosClase({ clase }: { clase: ClaseTienda }) {
  const filas: [string, string][] = [
    ["Día", fechaLarga(clase.fecha)],
    ["Hora", `${clase.hora} a ${clase.horaFin}`],
    ["Instructor", clase.instructor],
    ["Lugares", String(clase.disponibles)],
  ];
  return (
    <dl className={`${TARJETA} flex flex-col gap-2`}>
      {filas.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3">
          <dt className={SUAVE}>{k}</dt>
          <dd className="text-sm font-semibold first-letter:uppercase">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Lo que ve un visitante al tocar una clase. Sin `onEntrar` (no hay forma de mandar el código) se le manda a recepción. */
export function DetalleClaseVisitante({
  clase,
  onAtras,
  onEntrar,
}: {
  clase: ClaseTienda;
  onAtras: () => void;
  onEntrar?: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className="text-2xl font-extrabold">{clase.disciplina}</h1>
      <DatosClase clase={clase} />
      {clase.estado === "LLENA" && <p className={AVISO}>Esta clase está llena.</p>}
      {onEntrar ? (
        <button type="button" className={BOTON} onClick={onEntrar}>
          Entra para reservar
        </button>
      ) : (
        <p className={AVISO}>Para reservar, pregunta en recepción.</p>
      )}
    </div>
  );
}

export function DetalleClase({
  slug,
  clase,
  socio,
  onAtras,
  onReservada,
  onError,
}: {
  slug: string;
  clase: ClaseTienda;
  socio: Socio;
  onAtras: () => void;
  onReservada: () => Promise<void>;
  onError: (e: unknown) => void;
}) {
  // Una llave por intento: un doble toque no crea dos reservaciones.
  const [llave] = useState(() => crypto.randomUUID());
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bloqueo = clase.reservacionId
    ? "Ya tienes reservada esta clase."
    : !socio.puedeReservar
      ? SIN_PAQUETE
      : clase.estado === "LLENA"
        ? "Esta clase está llena."
        : null;

  async function reservar() {
    setEnviando(true);
    setError(null);
    try {
      await api.reservar(slug, clase.id, llave);
      await onReservada();
    } catch (e) {
      setError(mensajeDe(e));
      onError(e);
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className="text-2xl font-extrabold">{clase.disciplina}</h1>
      <DatosClase clase={clase} />
      {bloqueo && <p className={AVISO}>{bloqueo}</p>}
      {error && (
        <p role="alert" className={ERROR}>
          {error}
        </p>
      )}
      {!bloqueo && socio.paquete && !socio.paquete.ilimitado && (
        <p className={SUAVE}>
          Se usará 1 clase de tu paquete.
          {socio.paquete.clasesRestantes !== null && ` Te quedarán ${socio.paquete.clasesRestantes - 1}.`}
        </p>
      )}
      <button type="button" className={BOTON} disabled={!!bloqueo || enviando} onClick={() => void reservar()}>
        Confirmar reserva
      </button>
      <p className={SUAVE}>{textoCancelacion(socio.horasCancelacion)}</p>
    </div>
  );
}

function estadoPasado(r: ReservacionSocio) {
  switch (r.estado) {
    case "CLASE_CANCELADA":
      return "El gimnasio canceló la clase · se te devolvió";
    case "CANCELADA_DEVUELTA":
      return r.canceladaPorElGimnasio ? "La canceló el gimnasio · se te devolvió" : "Cancelada · se te devolvió";
    case "CANCELADA_PERDIDA":
      return "Cancelada tarde · la clase se perdió";
    case "COMPRA_ANULADA":
      return "Cancelada porque se anuló la compra";
    default:
      return "Reservada";
  }
}

export function Reservaciones({
  slug,
  socio,
  onAtras,
  onCambio,
  onError,
  ir,
}: {
  slug: string;
  socio: Socio;
  onAtras: () => void;
  onCambio: (mensaje: string) => Promise<void>;
  onError: (e: unknown) => void;
  ir: (vista: string) => void;
}) {
  const [porCancelar, setPorCancelar] = useState<(ReservacionSocio & { falta: string }) | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const porVenir = socio.reservaciones.filter((r) => r.porVenir);
  const historial = socio.reservaciones.filter((r) => !r.porVenir);

  async function cancelar(r: ReservacionSocio) {
    setEnviando(true);
    setError(null);
    try {
      const { devuelta } = await api.cancelar(slug, r.id);
      setPorCancelar(null);
      await onCambio(devuelta ? "Cancelaste tu clase y se te devolvió." : "Cancelaste tu clase. Por el tiempo que faltaba, se perdió.");
    } catch (e) {
      setPorCancelar(null);
      setError(mensajeDe(e));
      onError(e);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className="text-2xl font-extrabold">Mis reservaciones</h1>
      <p className={SUAVE}>{textoCancelacion(socio.horasCancelacion)}</p>
      <CambiosDelGimnasio socio={socio} />
      {error && (
        <p role="alert" className={ERROR}>
          {error}
        </p>
      )}
      {porVenir.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>No tienes clases por venir.</p>}
      {porVenir.map((r) => (
        <div key={r.id} className={`${TARJETA} flex flex-col gap-2`}>
          <div className="flex flex-col">
            <span className="font-semibold">{r.disciplina}</span>
            <span className={SUAVE}>
              {fechaLarga(r.fecha)} · {r.hora} · Instructor {r.instructor}
            </span>
          </div>
          {r.puedeCancelar && (
            <>
              <span className={SUAVE}>
                {r.devolveria ? "Si cancelas, se te devuelve la clase." : "Si cancelas ahora, pierdes la clase."}
              </span>
              <button type="button" className={BOTON_SECUNDARIO} onClick={() => setPorCancelar({ ...r, falta: faltaPara(r.inicio, Date.now()) })}>
                Cancelar clase
              </button>
            </>
          )}
          {r.marcada && <span className={SUAVE}>Tu asistencia ya está registrada.</span>}
        </div>
      ))}
      <button type="button" className={BOTON} onClick={() => ir("reservar")}>
        Reservar otra clase
      </button>
      {historial.length > 0 && (
        <>
          <h2 className="mt-2 font-semibold">Anteriores</h2>
          {historial.map((r) => (
            <div key={r.id} className={`${TARJETA} flex flex-col`}>
              <span className="font-semibold">{r.disciplina}</span>
              <span className={SUAVE}>
                {fechaLarga(r.fecha)} · {r.hora}
              </span>
              <span className={SUAVE}>{estadoPasado(r)}</span>
            </div>
          ))}
        </>
      )}
      {porCancelar && (
        <div role="dialog" aria-modal="true" aria-label="Cancelar clase" className="fixed inset-0 z-10 flex items-end justify-center bg-black/50 p-4">
          <div className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-white p-5">
            <h2 className="text-lg font-bold">¿Cancelar tu clase?</h2>
            <p className="text-sm">
              {porCancelar.disciplina}, {fechaLarga(porCancelar.fecha)} a las {porCancelar.hora}. {porCancelar.falta}.{" "}
              {porCancelar.devolveria ? "Se te devuelve la clase." : "Ya falta muy poco, así que no se te devuelve la clase."}
            </p>
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setPorCancelar(null)}>
              Mantener clase
            </button>
            <button type="button" className={BOTON} disabled={enviando} onClick={() => void cancelar(porCancelar)}>
              Sí, cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function MiPaquete({ socio, onAtras, ir }: { socio: Socio; onAtras: () => void; ir: (vista: string) => void }) {
  const cola = socio.enCola;
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className="text-2xl font-extrabold">Mi paquete</h1>
      <TarjetaPaquete socio={socio} />
      {cola && (
        <div className={`${TARJETA} flex flex-col gap-1`}>
          <span className="text-sm font-semibold text-black/60">En cola</span>
          <span className="font-semibold">{cola.nombre}</span>
          <span className={SUAVE}>
            {cola.clases === null ? "Clases ilimitadas" : clasesDe(cola.clases)} · {cola.vigenciaDias} días
          </span>
          {cola.empiezaComoMaximoEl && (
            <span className={SUAVE}>
              Empieza como máximo el {fechaConAnio(cola.empiezaComoMaximoEl)}, o antes si se agotan las clases.
            </span>
          )}
        </div>
      )}
      <button type="button" className={BOTON_SECUNDARIO} onClick={() => ir("paquetes")}>
        Ver paquetes
      </button>
    </div>
  );
}
