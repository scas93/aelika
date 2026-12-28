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
import { Atras, Aviso, BOTON, BOTON_SECUNDARIO, FilaMenu, Filas, Menu, Pildora, Resultado, SUAVE, TARJETA, TITULO, type TonoPildora } from "./ui";
import { iniciales } from "@/lib/marca";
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

/** Las de hoy en adelante que canceló el gimnasio. */
const canceladasPorElGimnasio = (socio: Socio) =>
  socio.reservaciones.filter(
    (r) => r.fecha >= socio.hoy && (r.estado === "CLASE_CANCELADA" || (r.estado === "CANCELADA_DEVUELTA" && r.canceladaPorElGimnasio)),
  );

/** Todavía no hay avisos por WhatsApp: lo que el gimnasio canceló o movió se dice en el inicio, arriba de todo. */
function CambiosDelGimnasio({ socio }: { socio: Socio }) {
  const porVenir = socio.reservaciones.filter((r) => r.fecha >= socio.hoy);
  const canceladas = canceladasPorElGimnasio(socio);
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

/** Los datos de la clase. `filaFinal` cambia «Lugares» por lo que explica un rechazo. */
function DatosClase({ clase, filaFinal }: { clase: ClaseTienda; filaFinal?: [string, string] }) {
  return (
    <Filas
      filas={[
        ["Día", <Dia key="d" fecha={clase.fecha} />],
        ["Hora", `${clase.hora} a ${clase.horaFin}`],
        ["Instructor", clase.instructor],
        filaFinal ?? ["Lugares", String(clase.disponibles)],
      ]}
    />
  );
}

const Dia = ({ fecha }: { fecha: string }) => <span className="inline-block first-letter:uppercase">{fechaLarga(fecha)}</span>;

/** Lo que ve un visitante al tocar una clase. Sin `onEntrar` (no hay forma de mandar el código) se le manda a recepción. */
export function DetalleClaseVisitante({
  clase,
  horasCancelacion,
  hayPrueba,
  onAtras,
  onEntrar,
  onPaquetes,
}: {
  clase: ClaseTienda;
  horasCancelacion: number;
  hayPrueba: boolean;
  onAtras: () => void;
  onEntrar?: () => void;
  onPaquetes: () => void;
}) {
  const llena = clase.estado === "LLENA";
  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} a="Horario" />
      <h1 className={TITULO}>{clase.disciplina}</h1>
      <DatosClase clase={clase} />
      {llena ? (
        <>
          <Aviso tipo="alerta" titulo="Esta clase está llena">
            Ya no quedan lugares.
          </Aviso>
          <button type="button" className={BOTON} onClick={onAtras}>
            Ver otras clases
          </button>
        </>
      ) : onEntrar ? (
        <>
          <Aviso tipo="info" titulo="Necesitas un paquete para reservar">
            Reservar gasta una clase de tu paquete.{hayPrueba && " Puedes empezar con una clase de prueba."}
          </Aviso>
          <button type="button" className={BOTON} onClick={onPaquetes}>
            Elegir paquete
          </button>
          <button type="button" className={BOTON_SECUNDARIO} onClick={onEntrar}>
            Ya soy socio · Entrar
          </button>
        </>
      ) : (
        <Aviso tipo="info">Para reservar, pregunta en recepción.</Aviso>
      )}
      <p className={`${SUAVE} text-center`}>{textoCancelacion(horasCancelacion)}</p>
    </div>
  );
}

interface Motivo {
  codigo: string;
  /** Lo que dijo el servidor; si la pantalla ya sabía que no procede, va vacío. */
  mensaje?: string;
}

/** Los códigos con los que el servidor dice que esta clase ya no se puede reservar (lo demás se puede reintentar). */
const RECHAZOS = new Set([
  "YA_RESERVADA",
  "MISMA_HORA",
  "CLASE_LLENA",
  "CLASE_CANCELADA",
  "CLASE_EMPEZADA",
  "FUERA_DE_VENTANA",
  "SIN_PAQUETE",
  "CLASE_FUERA_DE_VIGENCIA",
  "SIN_SALDO",
]);

export function DetalleClase({
  slug,
  clase,
  socio,
  textos,
  onAtras,
  onReservada,
  onError,
  ir,
}: {
  slug: string;
  clase: ClaseTienda;
  socio: Socio;
  textos: TextosDeCompra;
  onAtras: () => void;
  onReservada: () => Promise<void>;
  onError: (e: unknown) => void;
  ir: (vista: string) => void;
}) {
  // Una llave por intento: un doble toque no crea dos reservaciones.
  const [llave] = useState(() => crypto.randomUUID());
  const [enviando, setEnviando] = useState(false);
  const [rechazo, setRechazo] = useState<Motivo | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Lo que ya se sabe antes de intentar. Mientras se envía no se mira: al releer, la propia reservación lo cambiaría.
  const sabido: Motivo | null = enviando
    ? null
    : clase.reservacionId
      ? { codigo: "YA_RESERVADA" }
      : !socio.puedeReservar
        ? { codigo: socio.paquete ? "SIN_SALDO" : "SIN_PAQUETE" }
        : clase.estado === "LLENA"
          ? { codigo: "CLASE_LLENA" }
          : null;
  const motivo = rechazo ?? sabido;

  async function reservar() {
    setEnviando(true);
    setError(null);
    try {
      await api.reservar(slug, clase.id, llave);
      await onReservada();
    } catch (e) {
      if (e instanceof TiendaGimnasioError && e.code && RECHAZOS.has(e.code)) setRechazo({ codigo: e.code, mensaje: e.message });
      else setError(mensajeDe(e));
      onError(e);
      setEnviando(false);
    }
  }

  const horarios: Salida = ["Ver otros horarios", () => ir("reservar")];
  const misReservaciones: Salida = ["Ver mis reservaciones", () => ir("reservaciones")];
  const comprar: Salida = ["Comprar paquete", () => ir("paquetes")];
  const p = socio.paquete;

  let aviso: { titulo: string; texto?: string; salidas: Salida[]; filaFinal?: [string, string] } | null = null;
  if (motivo) {
    const { codigo, mensaje } = motivo;
    if (codigo === "CLASE_LLENA")
      aviso = {
        titulo: mensaje ? "Esta clase se acaba de llenar" : "Esta clase está llena",
        texto: mensaje
          ? "Otra persona tomó el último lugar justo antes que tú. No se descontó ninguna clase de tu paquete."
          : "Ya no quedan lugares.",
        salidas: [["Ver otras clases", () => ir("reservar")]],
      };
    else if (codigo === "YA_RESERVADA")
      aviso = { titulo: "Ya tienes reservada esta clase", salidas: [misReservaciones, horarios] };
    else if (codigo === "MISMA_HORA") {
      const otra = socio.reservaciones.find(
        (r) => r.estado === "ACTIVA" && r.fecha === clase.fecha && r.hora === clase.hora && r.claseId !== clase.id,
      );
      aviso = {
        titulo: "Ya tienes una clase a esa hora",
        texto: otra ? `Tienes ${otra.disciplina} el ${fechaLarga(otra.fecha)} a las ${otra.hora}. Cancela esa clase o elige otro horario.` : mensaje,
        salidas: [horarios, misReservaciones],
      };
    } else if (codigo === "CLASE_FUERA_DE_VIGENCIA")
      aviso = {
        titulo: "Esta clase queda fuera de tu paquete",
        texto: mensaje,
        // Con un paquete ya en cola no se puede comprar otro.
        salidas: socio.enCola ? [horarios] : [comprar, horarios],
        filaFinal: p ? ["Tu paquete vence", fechaConAnio(p.venceEl)] : undefined,
      };
    else if (codigo === "SIN_SALDO")
      aviso = {
        titulo: "No tienes clases disponibles",
        texto: mensaje ?? textos.otro,
        salidas: [comprar, misReservaciones],
        filaFinal: ["Tu saldo", "0 clases"],
      };
    else if (codigo === "SIN_PAQUETE")
      aviso = { titulo: "Necesitas un paquete para reservar", texto: mensaje ?? textos.sinPaquete, salidas: [comprar, horarios] };
    else aviso = { titulo: "No puedes reservar esta clase", texto: mensaje, salidas: [horarios] };
  }
  const llena = motivo?.codigo === "CLASE_LLENA";

  return (
    <div className="flex flex-col gap-3">
      <Atras onClick={onAtras} a="Horario" />
      <h1 className={TITULO}>{clase.disciplina}</h1>
      {aviso ? (
        <Aviso tipo="alerta" titulo={aviso.titulo} role={rechazo ? "alert" : undefined}>
          {aviso.texto}
        </Aviso>
      ) : (
        p &&
        !p.ilimitado && (
          <Aviso tipo="info" titulo="Se usará 1 clase">
            De tu {p.nombre}.{p.clasesRestantes !== null && ` Te quedarán ${p.clasesRestantes - 1}.`}
          </Aviso>
        )
      )}
      <DatosClase clase={clase} filaFinal={aviso?.filaFinal} />
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      )}
      {aviso?.salidas.map(([texto, alTocar], i) => (
        <button key={texto} type="button" className={i === 0 ? BOTON : BOTON_SECUNDARIO} onClick={alTocar}>
          {texto}
        </button>
      ))}
      {/* Con la clase llena no se enseña un botón apagado: solo la salida. */}
      {!llena && (
        <button type="button" className={BOTON} disabled={!!motivo || enviando} onClick={() => void reservar()}>
          Confirmar reserva
        </button>
      )}
      <p className={`${SUAVE} text-center`}>{textoCancelacion(socio.horasCancelacion)}</p>
    </div>
  );
}

type Salida = [string, () => void];

/** Recién reservada. El saldo ya es el que quedó. */
export function ClaseReservada({ clase, socio, onInicio }: { clase: ClaseTienda; socio: Socio; onInicio: () => void }) {
  const p = socio.paquete;
  return (
    <div className="flex flex-col gap-3">
      <Resultado icono="exito" tono="exito" titulo="Clase reservada">
        Te esperamos, {socio.nombre.split(" ")[0]}.
      </Resultado>
      <Filas
        filas={[
          ["Clase", clase.disciplina],
          ["Día", <Dia key="d" fecha={clase.fecha} />],
          ["Hora", `${clase.hora} a ${clase.horaFin}`],
          ...(p ? ([["Te quedan", p.ilimitado ? "Clases ilimitadas" : clasesDe(p.clasesRestantes ?? 0)]] as [string, string][]) : []),
        ]}
      />
      <Aviso tipo="exito" role="status" titulo="Tu reservación está confirmada">
        La ves en Mis reservaciones.
      </Aviso>
      <button type="button" className={BOTON} onClick={onInicio}>
        Ir al inicio
      </button>
    </div>
  );
}

const BOTON_EN_TARJETA = `${BOTON_SECUNDARIO} !min-h-10 !text-sm`;

function TarjetaReserva({
  r,
  hoy,
  estado,
  children,
}: {
  r: ReservacionSocio;
  hoy: string;
  estado: [string, TonoPildora];
  children: React.ReactNode;
}) {
  return (
    <article className={`${TARJETA} flex flex-col gap-3`}>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="gym-avatar shrink-0 !bg-(--marca-tinte) !text-(--marca-tinte-texto)">
          {iniciales(r.disciplina)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-bold">{r.disciplina}</span>
          <span className="text-xs text-(--apagado) first-letter:uppercase">
            {r.fecha === hoy ? "Hoy" : fechaLarga(r.fecha)} · {r.hora}
          </span>
          <span className="text-xs text-(--apagado)">Instructor {r.instructor}</span>
        </span>
        <Pildora tono={estado[1]}>{estado[0]}</Pildora>
      </div>
      {children}
    </article>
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
  const canceladas = canceladasPorElGimnasio(socio);
  const saldo = socio.paquete && !socio.paquete.ilimitado ? socio.paquete.clasesRestantes : null;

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
      {error && (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      )}
      {/* Todavía no hay avisos por WhatsApp: lo que el gimnasio canceló se ve aquí primero. */}
      {canceladas.map((r) => (
        <TarjetaReserva key={r.id} r={r} hoy={socio.hoy} estado={["Cancelada por el gimnasio", "neutro"]}>
          <p className="text-sm text-(--exito)">Te devolvimos la clase. Ya está de nuevo en tu paquete.</p>
          <button type="button" className={BOTON_EN_TARJETA} onClick={() => ir("reservar")}>
            Reservar otra clase
          </button>
        </TarjetaReserva>
      ))}
      {porVenir.length === 0 && <p className={`${TARJETA} ${SUAVE}`}>No tienes clases por venir.</p>}
      {porVenir.map((r) => (
        <TarjetaReserva
          key={r.id}
          r={r}
          hoy={socio.hoy}
          estado={r.cambioDeHorario ? ["Cambió de horario", "marca"] : ["Confirmada", "exito"]}
        >
          {r.cambioDeHorario && <p className="text-sm text-(--exito)">El gimnasio movió esta clase. Puedes cancelar sin costo.</p>}
          {r.puedeCancelar && (
            <>
              {!r.cambioDeHorario &&
                (r.devolveria ? (
                  <p className="text-sm text-(--exito)">Si cancelas, se te devuelve la clase.</p>
                ) : (
                  <p className="text-sm text-(--rosa-texto)">Si cancelas ahora, pierdes la clase.</p>
                ))}
              <button
                type="button"
                className={BOTON_EN_TARJETA}
                onClick={() => setPorCancelar({ ...r, falta: faltaPara(r.inicio, Date.now()) })}
              >
                Cancelar clase
              </button>
            </>
          )}
          {r.marcada && <p className={SUAVE}>Tu asistencia ya está registrada.</p>}
        </TarjetaReserva>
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
        <div role="dialog" aria-modal="true" aria-label="Cancelar clase" className="fixed inset-0 z-10 flex items-end justify-center bg-black/50">
          <div className="gym-hoja">
            <div className="flex items-center justify-between gap-3">
              <h2 className="gym-titulo">¿Cancelar tu clase?</h2>
              <button type="button" aria-label="Cerrar" onClick={() => setPorCancelar(null)} className="gym-avatar cursor-pointer !text-lg">
                ×
              </button>
            </div>
            <p className={SUAVE}>
              {porCancelar.disciplina}, {fechaLarga(porCancelar.fecha)} a las {porCancelar.hora}. {porCancelar.falta}.{" "}
              {porCancelar.devolveria ? "Se te devuelve la clase." : "Ya falta muy poco, así que no se te devuelve la clase."}
              {!porCancelar.devolveria && saldo !== null && ` ${saldo === 1 ? "Queda 1 clase" : `Quedan ${saldo} clases`} en tu paquete.`}
            </p>
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setPorCancelar(null)}>
              Mantener clase
            </button>
            <button type="button" className={BOTON} disabled={enviando} onClick={() => void cancelar(porCancelar)}>
              Cancelar clase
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
