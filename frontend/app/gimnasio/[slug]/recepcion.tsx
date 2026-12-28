import type { DiaSemana, HorarioSemana } from "@/lib/api";
import { telefonoConPrefijo, type InfoGimnasio } from "@/lib/gimnasio-tienda-api";
import { Filas } from "./ui";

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

/** «Lunes a viernes, 06:00 a 21:00»: une los días seguidos con las mismas horas; los cerrados no salen. */
export function lineasDeHorario(horario: HorarioSemana | null | undefined): string[] {
  const grupos: { de: string; a: string; dias: number; horas: string }[] = [];
  let seguido = false;
  for (const [dia, nombre] of DIAS) {
    const d = horario?.[dia];
    if (!d?.abierto || !d.apertura || !d.cierre) {
      seguido = false;
      continue;
    }
    const horas = `${d.apertura} a ${d.cierre}`;
    const ultimo = grupos.at(-1);
    if (seguido && ultimo?.horas === horas) {
      ultimo.a = nombre;
      ultimo.dias++;
    } else grupos.push({ de: nombre, a: nombre, dias: 1, horas });
    seguido = true;
  }
  return grupos.map((g) => {
    const dias = g.dias === 1 ? g.de : `${g.de} ${g.dias === 2 ? "y" : "a"} ${g.a.toLowerCase()}`;
    return `${dias}, ${g.horas}`;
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
