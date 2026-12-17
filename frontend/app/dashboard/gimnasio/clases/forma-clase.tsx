"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiError,
  cancelarClaseGimnasio,
  crearClaseGimnasio,
  editarClaseGimnasio,
  type AlcanceClase,
  type ClaseGimnasio,
  type Disciplina,
  type PeriodoSerie,
} from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { DIAS, diaIso, fechaLarga, listaDias, textoSerie } from "../modelo";
import { Campo, ENLACE, ErrorBanner, Interruptor, Opcion, TEXTO_SUAVE, mensajeDe } from "../ui";
import Button from "../../_components/Button";
import Modal from "../../_components/Modal";
import SidePanel from "../../_components/SidePanel";

const PERIODOS: { valor: PeriodoSerie; texto: string }[] = [
  { valor: "UNA_SEMANA", texto: "1 semana" },
  { valor: "DOS_SEMANAS", texto: "2 semanas" },
  { valor: "UN_MES", texto: "1 mes" },
  { valor: "DOS_MESES", texto: "2 meses" },
];

const entero = (t: string) => /^\d+$/.test(t.trim()) && Number(t) > 0;

function Alcance({ clase, valor, onCambio }: { clase: ClaseGimnasio; valor: AlcanceClase; onCambio: (a: AlcanceClase) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <Opcion type="radio" name="alcance" checked={valor === "SOLO"} onChange={() => onCambio("SOLO")} etiqueta="Solo esta clase" ayuda={`${fechaLarga(clase.fecha)} · ${clase.hora}`} />
      <Opcion type="radio" name="alcance" checked={valor === "SIGUIENTES"} onChange={() => onCambio("SIGUIENTES")} etiqueta="Esta y las siguientes" ayuda={textoSerie(clase.serie!)} />
    </fieldset>
  );
}

function SinDisciplinas({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  return (
    <Modal
      open
      title="Nueva clase"
      onClose={onClose}
      footer={<Button onClick={() => router.push("/dashboard/gimnasio/disciplinas")}>Administrar disciplinas</Button>}
    >
      <p className="text-sm text-admin-ink">Primero agrega al menos una disciplina: cada clase lleva una.</p>
    </Modal>
  );
}

export default function FormaClase({
  clase,
  fechaInicial,
  disciplinas,
  onClose,
  onListo,
}: {
  clase: ClaseGimnasio | null;
  fechaInicial: string;
  disciplinas: Disciplina[];
  onClose: () => void;
  onListo: () => Promise<void>;
}) {
  const { token } = useSession();
  const [alcance, setAlcance] = useState<AlcanceClase>("SOLO");
  const [disciplinaId, setDisciplinaId] = useState(clase?.disciplinaId ?? "");
  const [instructor, setInstructor] = useState(clase?.instructor ?? "");
  const [cupo, setCupo] = useState(clase ? String(clase.cupo) : "");
  const [duracion, setDuracion] = useState(clase ? String(clase.duracionMinutos) : "");
  const [fecha, setFecha] = useState(clase?.fecha ?? fechaInicial);
  const [hora, setHora] = useState(clase?.hora ?? "");
  const [repetir, setRepetir] = useState(false);
  // `null` = no ha elegido días a mano: el marcado es el de la fecha de inicio y la sigue.
  const [diasElegidos, setDiasElegidos] = useState<number[] | null>(null);
  const dias = diasElegidos ?? (fecha ? [diaIso(fecha)] : []);
  const [periodo, setPeriodo] = useState<PeriodoSerie>("UNA_SEMANA");
  const [cancelando, setCancelando] = useState(false);
  // Avisos que piden confirmar antes de guardar: la API contesta 409 con un código y se repite con la confirmación.
  const [confirmar, setConfirmar] = useState<{ tipo: "misma-hora" | "reservaciones"; mensaje: string } | null>(null);
  const [intento, setIntento] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enSerie = alcance === "SIGUIENTES";
  // Si la clase es de una disciplina ya quitada, se sigue mostrando.
  const opciones = clase && !disciplinas.some((d) => d.id === clase.disciplinaId)
    ? [...disciplinas, { id: clase.disciplinaId, nombre: clase.disciplina, clases: 0 }]
    : disciplinas;

  const errores = {
    disciplina: disciplinaId ? "" : "Elige una disciplina.",
    instructor: instructor.trim() ? "" : "Escribe el nombre del instructor.",
    cupo: entero(cupo) ? "" : "Escribe cuántas personas caben. Debe ser mayor que 0.",
    duracion: entero(duracion) ? "" : "Escribe cuántos minutos dura la clase. Debe ser mayor que 0.",
    fecha: fecha ? "" : "Elige la fecha de inicio.",
    hora: hora ? "" : "Elige la hora de inicio.",
    dias: !repetir || dias.length ? "" : "Elige al menos un día para repetir la clase.",
  };
  const ver = (k: keyof typeof errores) => (intento ? errores[k] || undefined : undefined);

  async function ejecutar(accion: () => Promise<unknown>, porDefecto: string) {
    setGuardando(true);
    setError(null);
    try {
      await accion();
      await onListo();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && (err.code === "CLASE_MISMA_HORA" || err.code === "CAMBIO_CON_RESERVACIONES")) {
        setConfirmar({ tipo: err.code === "CLASE_MISMA_HORA" ? "misma-hora" : "reservaciones", mensaje: err.message });
      } else setError(mensajeDe(err, porDefecto));
      setGuardando(false);
    }
  }

  /** `confirmado`: ya se vio el aviso («Ya hay una clase a esa hora» o «tiene N reservaciones») y se quiere seguir. */
  function guardar(e?: React.FormEvent, confirmado = false) {
    e?.preventDefault();
    setIntento(true);
    if (Object.values(errores).some(Boolean)) return;
    setConfirmar(null);
    const datos = { disciplinaId, instructor: instructor.trim(), cupo: Number(cupo), duracionMinutos: Number(duracion), hora };
    void ejecutar(
      () =>
        clase
          ? editarClaseGimnasio(token, clase.id, { ...datos, alcance, ...(enSerie ? {} : { fecha }), ...(confirmado ? { confirmarReservaciones: true } : {}) })
          : crearClaseGimnasio(token, { ...datos, fecha, ...(repetir ? { dias, periodo } : {}), ...(confirmado ? { confirmarMismaHora: true } : {}) }),
      "No se pudo guardar la clase",
    );
  }

  if (confirmar) {
    const reservaciones = confirmar.tipo === "reservaciones";
    return (
      <Modal
        open
        title={reservaciones ? "Esta clase tiene reservaciones" : "Ya hay una clase a esa hora"}
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmar(null)} disabled={guardando}>
              Volver
            </Button>
            <Button disabled={guardando} onClick={() => guardar(undefined, true)}>
              {reservaciones ? "Guardar cambios" : "Crear otra"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-admin-ink">{confirmar.mensaje}</p>
        {reservaciones && <p className={TEXTO_SUAVE}>El sistema no manda avisos por WhatsApp todavía: avísales por tu cuenta.</p>}
      </Modal>
    );
  }

  if (clase && cancelando) {
    return (
      <Modal
        open
        title="¿Cancelar esta clase?"
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelando(false)}>
              Mantener clase
            </Button>
            <Button variant="danger" disabled={guardando} onClick={() => ejecutar(() => cancelarClaseGimnasio(token, clase.id, alcance), "No se pudo cancelar la clase")}>
              Cancelar clase
            </Button>
          </>
        }
      >
        <p className={TEXTO_SUAVE}>
          {clase.disciplina} · {fechaLarga(clase.fecha)} · {clase.hora}
        </p>
        {clase.serie && <Alcance clase={clase} valor={alcance} onCambio={setAlcance} />}
        <p className="text-sm text-admin-ink">
          {enSerie
            ? "Esta clase y las siguientes de la serie quedan marcadas como canceladas. Las anteriores no cambian."
            : "La clase queda marcada como cancelada."}{" "}
          No se puede reactivar.
        </p>
        <p className="text-sm text-admin-ink">
          Si alguien tiene reservada {enSerie ? "alguna de estas clases" : "esta clase"}, se le devuelve la clase a su paquete y su vigencia se amplía hasta 7 días
          después de la clase cancelada, si le queda menos. El sistema no manda avisos por WhatsApp todavía: avísales por tu cuenta.
        </p>
        <ErrorBanner texto={error} />
      </Modal>
    );
  }

  if (!clase && disciplinas.length === 0) {
    return <SinDisciplinas onClose={onClose} />;
  }

  return (
    <SidePanel
      open
      title={clase ? "Editar clase" : "Nueva clase"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="forma-clase" disabled={guardando}>
            {clase ? "Guardar cambios" : "Guardar clase"}
          </Button>
        </>
      }
    >
      <form id="forma-clase" onSubmit={guardar} noValidate className="flex flex-col gap-4">
        {clase?.serie && (
          <>
            <span className="text-sm font-bold text-admin-ink">Aplicar cambios a</span>
            <Alcance
              clase={clase}
              valor={alcance}
              onCambio={(a) => {
                setAlcance(a);
                setFecha(clase.fecha);
              }}
            />
          </>
        )}
        <Campo etiqueta="Nombre del instructor" error={ver("instructor")}>
          <input className="admin-input" value={instructor} onChange={(e) => setInstructor(e.target.value)} placeholder="Ej. Diego Ramírez" maxLength={80} />
        </Campo>
        <Campo etiqueta="Disciplina" error={ver("disciplina")}>
          <select className="admin-input" value={disciplinaId} onChange={(e) => setDisciplinaId(e.target.value)}>
            <option value="">Elige una disciplina</option>
            {opciones.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <div className="grid grid-cols-2 items-start gap-3 max-md:grid-cols-1">
          <Campo etiqueta="Cupo" ayuda="Personas que pueden reservar." error={ver("cupo")}>
            <input className="admin-input" value={cupo} onChange={(e) => setCupo(e.target.value)} inputMode="numeric" placeholder="14" />
          </Campo>
          <Campo etiqueta="Duración" ayuda="En minutos." error={ver("duracion")}>
            <input className="admin-input" value={duracion} onChange={(e) => setDuracion(e.target.value)} inputMode="numeric" placeholder="50" />
          </Campo>
          <Campo etiqueta="Fecha de inicio" ayuda={enSerie ? "Para cambiar días o fechas, cancela la serie y crea otra." : undefined} error={ver("fecha")}>
            <input className="admin-input" type="date" value={fecha} disabled={enSerie} onChange={(e) => setFecha(e.target.value)} />
          </Campo>
          <Campo etiqueta="Hora de inicio" ayuda="Hora de Ciudad de México." error={ver("hora")}>
            <input className="admin-input" type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
          </Campo>
        </div>
        {!clase && (
          <Interruptor
            etiqueta="Repetir clase"
            ayuda="Se crea la misma clase cada semana."
            activo={repetir}
            onCambio={setRepetir}
          />
        )}
        {repetir && (
          <>
            <span className="text-sm font-semibold text-admin-ink">Se repite los días</span>
            <div className="flex flex-wrap gap-2">
              {DIAS.map((d) => (
                <Button
                  key={d.n}
                  type="button"
                  variant={dias.includes(d.n) ? "primary" : "secondary"}
                  size="tabla"
                  aria-pressed={dias.includes(d.n)}
                  onClick={() => setDiasElegidos(dias.includes(d.n) ? dias.filter((x) => x !== d.n) : [...dias, d.n])}
                >
                  {d.corto}
                </Button>
              ))}
            </div>
            {ver("dias") ? (
              <span className="text-sm text-red-600">{ver("dias")}</span>
            ) : (
              dias.length > 0 && <span className="text-xs text-admin-ink-soft">Se repite cada semana, {listaDias(dias)}.</span>
            )}
            <Campo etiqueta="Repetir durante" ayuda="Desde la fecha de inicio. Todas las clases se crean al guardar.">
              <select className="admin-input" value={periodo} onChange={(e) => setPeriodo(e.target.value as PeriodoSerie)}>
                {PERIODOS.map((p) => (
                  <option key={p.valor} value={p.valor}>
                    {p.texto}
                  </option>
                ))}
              </select>
            </Campo>
          </>
        )}
        <ErrorBanner texto={error} />
        {clase && (
          <button type="button" className={`self-start ${ENLACE}`} onClick={() => setCancelando(true)}>
            Cancelar esta clase
          </button>
        )}
      </form>
    </SidePanel>
  );
}
