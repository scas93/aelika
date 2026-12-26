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
import { Atras, Aviso, BOTON, BOTON_SECUNDARIO, FilaMenu, Menu, Pildora, SUAVE, TARJETA, TITULO, type TonoPildora } from "./ui";
import type { TextosDeCompra } from "./comunes";

const mensajeDe = (e: unknown) => (e instanceof TiendaGimnasioError ? e.message : "Algo salió mal. Intenta de nuevo.");

const clasesDe = (n: number) => `${n} ${n === 1 ? "clase" : "clases"}`;

const ESTADO_PAQUETE: Partial<Record<Socio["estadoPaquete"], [string, TonoPildora]>> = {
  ACTIVO: ["Activo", "exito"],
  POR_VENCER: ["Por vencer", "violeta"],
  VENCIDO: ["Vencido", "rosa"],
  SIN_CLASES: ["Sin clases", "rosa"],
  PRUEBA: ["Prueba", "marca"],
};

function ChipEstado({ socio }: { socio: Socio }) {
  const estado = ESTADO_PAQUETE[socio.estadoPaquete];
  return estado ? (
    <span className="self-start">
      <Pildora tono={estado[1]}>{estado[0]}</Pildora>
    </span>
  ) : null;
}

function TarjetaPaquete({ socio, textos }: { socio: Socio; textos: TextosDeCompra }) {
  const p = socio.paquete;
  if (!p)
    return (
      <div className={`${TARJETA} flex flex-col gap-1`}>
        <ChipEstado socio={socio} />
        <span className="font-semibold">{socio.tuvoPaquete ? "Tu paquete venció" : "Todavía no tienes paquete"}</span>
        <span className={SUAVE}>{textos.sinPaquete}</span>
      </div>
    );
  const total = p.clasesTotales ?? 0;
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-(--marca-tarjeta) p-4">
      <ChipEstado socio={socio} />
      <span className="text-sm font-bold tracking-widest text-(--marca-tinte-texto) uppercase">{p.nombre}</span>
      <span className="text-4xl font-extrabold">
        {p.ilimitado ? "Ilimitado" : p.clasesRestantes}
        {!p.ilimitado && <span className="text-base font-bold"> {p.clasesRestantes === 1 ? "clase disponible" : "clases disponibles"}</span>}
      </span>
      {!p.ilimitado && total > 0 && (
        <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-white">
          <span className="block h-full bg-marca" style={{ width: `${Math.min(100, (100 * (p.clasesRestantes ?? 0)) / total)}%` }} />
        </span>
      )}
      <span className={SUAVE}>Vence el {fechaConAnio(p.venceEl)}</span>
      {p.vigenciaExtendida && <span className="text-sm text-(--exito)">Se amplió porque el gimnasio canceló una clase.</span>}
      {!p.ilimitado && p.clasesRestantes === 0 && <span className={SUAVE}>{textos.otro}</span>}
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
        <Aviso
          key={r.id}
          tipo="error"
          role="status"
          titulo={`El gimnasio canceló ${r.estado === "CLASE_CANCELADA" ? "la clase" : "tu reservación"} de ${r.disciplina}`}
        >
          {`Era el ${fechaLarga(r.fecha)} a las ${r.hora}. Te devolvimos la clase. Ya está de nuevo en tu paquete.`}
        </Aviso>
      ))}
      {movidas.map((r) => (
        <Aviso key={r.id} tipo="alerta" role="status" titulo={`El gimnasio movió la clase de ${r.disciplina}`}>
          {`Ahora es el ${fechaLarga(r.fecha)} a las ${r.hora}. Puedes cancelar sin costo.`}
        </Aviso>
      ))}
    </>
  );
}

export function InicioSocio({
  socio,
  ir,
  solicitud,
  textos,
}: {
  socio: Socio;
  textos: TextosDeCompra;
  ir: (vista: string) => void;
  /** La tarjeta de lo que pidió (pendiente o caducada), si hay. */
  solicitud?: React.ReactNode;
}) {
  const proximas = socio.reservaciones.filter((r) => r.porVenir);
  const proxima = proximas[0];
  return (
    <div className="flex flex-col gap-3">
      <h1 className={TITULO}>Hola, {socio.nombre.split(" ")[0]}</h1>
      <CambiosDelGimnasio socio={socio} />
      {socio.pagoReembolsado && (
        <Aviso tipo="alerta" role="status" titulo={`Te reembolsamos tu pago de ${socio.pagoReembolsado.paquete}`}>
          {socio.pagoReembolsado.mensaje}
        </Aviso>
      )}
      {solicitud}
      {/* Sin paquete y con algo pedido, la tarjeta de lo pedido dice todo. */}
      {(socio.paquete || !socio.solicitud) && <TarjetaPaquete socio={socio} textos={textos} />}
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
      <Menu>
        <FilaMenu icono="calendario" titulo="Reservar clase" detalle="Elige día, hora e instructor" onClick={() => ir("reservar")} />
        <FilaMenu
          icono="reloj"
          titulo="Mis reservaciones"
          detalle={proximas.length ? `${proximas.length} por venir` : "No tienes clases por venir"}
          onClick={() => ir("reservaciones")}
        />
        <FilaMenu icono="estrella" titulo="Comprar paquete" detalle={textos.menu} onClick={() => ir("paquetes")} />
        <FilaMenu icono="llave" titulo="Mi paquete" detalle="Saldo, vigencia y paquete en cola" onClick={() => ir("paquete")} />
      </Menu>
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
      <Atras onClick={onAtras} a="Horario" />
      <h1 className={TITULO}>{clase.disciplina}</h1>
      <DatosClase clase={clase} />
      {clase.estado === "LLENA" && <Aviso tipo="alerta">Esta clase está llena.</Aviso>}
      {onEntrar ? (
        <button type="button" className={BOTON} onClick={onEntrar}>
          Entra para reservar
        </button>
      ) : (
        <Aviso tipo="info">Para reservar, pregunta en recepción.</Aviso>
      )}
    </div>
  );
}

export function DetalleClase({
  slug,
  clase,
  socio,
  textos,
  onAtras,
  onReservada,
  onError,
}: {
  slug: string;
  clase: ClaseTienda;
  socio: Socio;
  textos: TextosDeCompra;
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
      ? textos.sinPaquete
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
      <Atras onClick={onAtras} a="Horario" />
      <h1 className={TITULO}>{clase.disciplina}</h1>
      <DatosClase clase={clase} />
      {bloqueo && <Aviso tipo="alerta">{bloqueo}</Aviso>}
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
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
      <h1 className={TITULO}>Mis reservaciones</h1>
      <p className={SUAVE}>{textoCancelacion(socio.horasCancelacion)}</p>
      <CambiosDelGimnasio socio={socio} />
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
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

export function MiPaquete({
  socio,
  onAtras,
  ir,
  textos,
}: {
  socio: Socio;
  onAtras: () => void;
  ir: (vista: string) => void;
  textos: TextosDeCompra;
}) {
  const cola = socio.enCola;
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} />
      <h1 className={TITULO}>Mi paquete</h1>
      <TarjetaPaquete socio={socio} textos={textos} />
      {cola && (
        <div className={`${TARJETA} flex flex-col gap-1`}>
          <span className="text-sm font-semibold text-(--apagado)">En cola</span>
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
