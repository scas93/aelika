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

/** «6» o «6:30»: sin cero a la izquierda y sin los minutos en punto. */
const horaCorta = (hora: string) => hora.replace(/^0/, "").replace(/:00$/, "");

/** «Lun a vie · 6 a 21 h» (la del inicio). */
export function lineasCortasDeHorario(horario: HorarioSemana | null | undefined): string[] {
  const corto = (i: number) => DIAS[i][1].slice(0, 3);
  return gruposDeHorario(horario).map(({ de, a, apertura, cierre }) => {
    const dias = de === a ? corto(de) : `${corto(de)} ${a - de === 1 ? "y" : "a"} ${corto(a).toLowerCase()}`;
    return `${dias} · ${horaCorta(apertura)} a ${horaCorta(cierre)} h`;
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

/** Cada mitad de la fila de mapa y horario: ícono a la izquierda y texto al lado. */
const CELDA = "flex min-w-0 flex-1 basis-0 items-center gap-2 p-3";
const ICONO_DE_CELDA = "gym-menu__icono !size-8";

/** Los datos de contacto del inicio. Cada uno sale solo si existe; sin ninguno no se pinta nada. */
export function TarjetaContacto({ datos }: { datos: DatosRecepcion }) {
  const { ubicacion, telefono } = datos;
  const horario = lineasCortasDeHorario(datos.horario);
  if (!ubicacion && !telefono && !horario.length) return null;
  return (
    <section aria-label="Contacto" className="gym-menu wrap-anywhere">
      {(ubicacion || horario.length > 0) && (
        // A partes iguales y con la misma altura; si solo hay uno, ocupa todo el ancho.
        <div className="flex divide-x divide-(--linea)">
          {ubicacion && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ubicacion)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${CELDA} active:opacity-80`}
            >
              <span className={ICONO_DE_CELDA}>
                <Icono nombre="pin" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-bold">Ver en mapa</span>
                {/* Solo calle y número; la dirección completa va en el mapa. */}
                <span className="truncate text-xs text-(--apagado)">{ubicacion.split(",")[0].trim()}</span>
              </span>
            </a>
          )}
          {horario.length > 0 && (
            <div className={CELDA}>
              <span className={ICONO_DE_CELDA}>
                <Icono nombre="reloj" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-xs text-(--apagado)">Recepción</span>
                <span className="text-[13px] font-bold">
                  {horario.map((linea) => {
                    const [dias, horas] = linea.split(" · ");
                    // En media tarjeta la línea se parte: los días y las horas, cada uno entero.
                    return (
                      <span key={linea} className="block">
                        <span className="inline-block">{dias} ·</span> <span className="inline-block">{horas}</span>
                      </span>
                    );
                  })}
                </span>
              </span>
            </div>
          )}
        </div>
      )}
      {telefono && (
        <div className="px-3 py-2">
          <a href={`tel:+52${telefono}`} className={`${BOTON_SECUNDARIO} !min-h-9 !text-sm`}>
            <span className="size-4">
              <Icono nombre="telefono" />
            </span>
            Llamar a recepción
          </a>
        </div>
      )}
    </section>
  );
}
