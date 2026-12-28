import type { DiaSemana, HorarioSemana } from "@/lib/api";
import { telefonoConPrefijo, type InfoGimnasio } from "@/lib/gimnasio-tienda-api";
import { BOTON_SECUNDARIO, Filas, Icono } from "./ui";

const DIAS: [DiaSemana, string][] = [
  ["lunes", "Lunes"],
  ["martes", "Martes"],
  ["miercoles", "Miércoles"],
  ["jueves", "Jueves"],
  ["viernes", "Viernes"],
  ["sabado", "Sábado"],
  ["domingo", "Domingo"],
];

export type DatosRecepcion = Pick<InfoGimnasio, "ubicacion" | "telefono" | "horario">;

/** Une los días seguidos con las mismas horas; los cerrados no salen. `de` y `a` son posiciones en `DIAS`. */
function gruposDeHorario(horario: HorarioSemana | null | undefined) {
  const grupos: { de: number; a: number; apertura: string; cierre: string }[] = [];
  DIAS.forEach(([dia], i) => {
    const d = horario?.[dia];
    if (!d?.abierto || !d.apertura || !d.cierre) return;
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.a === i - 1 && ultimo.apertura === d.apertura && ultimo.cierre === d.cierre) ultimo.a = i;
    else grupos.push({ de: i, a: i, apertura: d.apertura, cierre: d.cierre });
  });
  return grupos;
}

/** «Lunes a viernes, 06:00 a 21:00» (la de «Habla con recepción»). */
export function lineasDeHorario(horario: HorarioSemana | null | undefined): string[] {
  return gruposDeHorario(horario).map(({ de, a, apertura, cierre }) => {
    const dias = de === a ? DIAS[de][1] : `${DIAS[de][1]} ${a - de === 1 ? "y" : "a"} ${DIAS[a][1].toLowerCase()}`;
    return `${dias}, ${apertura} a ${cierre}`;
  });
}

const sinCero = (hora: string) => hora.replace(/^0/, "");

/** «Lun a vie · 6:00 a 21:00» (la del inicio). */
export function lineasCortasDeHorario(horario: HorarioSemana | null | undefined): string[] {
  const corto = (i: number) => DIAS[i][1].slice(0, 3);
  return gruposDeHorario(horario).map(({ de, a, apertura, cierre }) => {
    const dias = de === a ? corto(de) : `${corto(de)} ${a - de === 1 ? "y" : "a"} ${corto(a).toLowerCase()}`;
    return `${dias} · ${sinCero(apertura)} a ${sinCero(cierre)}`;
  });
}

const Lineas = ({ lineas }: { lineas: string[] }) => (
  <>
    {lineas.map((l) => (
      <span key={l} className="block">
        {l}
      </span>
    ))}
  </>
);

/** La tarjeta de «Habla con recepción» cuando el gimnasio capturó algún dato. */
export function TarjetaRecepcion({ gimnasio, datos }: { gimnasio: string; datos: DatosRecepcion }) {
  const horario = lineasDeHorario(datos.horario);
  return (
    <Filas
      filas={[
        ["Dónde", <Lineas key="d" lineas={[`Recepción de ${gimnasio}`, ...(datos.ubicacion ? [datos.ubicacion] : [])]} />],
        ...(horario.length ? [["Horario", <Lineas key="h" lineas={horario} />] as [string, React.ReactNode]] : []),
        ...(datos.telefono ? [["Teléfono", telefonoConPrefijo(datos.telefono)] as [string, React.ReactNode]] : []),
      ]}
    />
  );
}

/** Los datos de contacto del inicio. Cada uno sale solo si existe; sin ninguno no se pinta nada. */
export function TarjetaContacto({ datos }: { datos: DatosRecepcion }) {
  const { ubicacion, telefono } = datos;
  const horario = lineasCortasDeHorario(datos.horario);
  if (!ubicacion && !telefono && !horario.length) return null;
  return (
    <section aria-label="Contacto" className="gym-menu wrap-anywhere">
      {ubicacion && (
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ubicacion)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="gym-menu__fila active:opacity-80"
        >
          <span className="gym-menu__icono">
            <Icono nombre="pin" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm">{ubicacion}</span>
            <span className="text-sm font-bold underline">Cómo llegar</span>
          </span>
        </a>
      )}
      {horario.length > 0 && (
        <div className="gym-menu__fila !cursor-auto">
          <span className="gym-menu__icono">
            <Icono nombre="reloj" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[13px] text-(--apagado)">Recepción</span>
            <span className="text-sm font-bold">
              <Lineas lineas={horario} />
            </span>
          </span>
        </div>
      )}
      {telefono && (
        <div className="px-4 py-3">
          <a href={`tel:+52${telefono}`} className={BOTON_SECUNDARIO}>
            <span className="size-5">
              <Icono nombre="telefono" />
            </span>
            Llamar a recepción
          </a>
        </div>
      )}
    </section>
  );
}
