import type { DiaSemana, HorarioDia, HorarioSemana } from "@/lib/api";
import { DIAS, errorDeDia } from "@/lib/reglas-venta";
import Interruptor from "./interruptor";
import Selector from "./selector";
import { BotonAlta, MensajeError } from "./ui";

// Horas en punto de 05:00 a 23:00, como en el diseño.
const HORAS = Array.from({ length: 19 }, (_, i) => `${String(i + 5).padStart(2, "0")}:00`);
/** Si lo guardado no es una hora en punto (se cambió en Ajustes), se conserva como opción. */
const opciones = (actual: string | null) => (actual && !HORAS.includes(actual) ? [...HORAS, actual].sort() : HORAS);

export default function HorarioSemanal({ horario, onChange, mostrarErrores }: { horario: HorarioSemana; onChange: (h: HorarioSemana) => void; mostrarErrores: boolean }) {
  const cambiar = (dia: DiaSemana, parte: Partial<HorarioDia>) => onChange({ ...horario, [dia]: { ...horario[dia], ...parte } });
  const lunes = horario.lunes;

  function copiarLunes() {
    onChange(
      Object.fromEntries(DIAS.map(({ key }) => [key, horario[key].abierto ? { ...horario[key], apertura: lunes.apertura, cierre: lunes.cierre } : horario[key]])) as HorarioSemana,
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {DIAS.map(({ key, nombre }) => {
        const dia = horario[key];
        const error = mostrarErrores ? errorDeDia(dia) : null;
        return (
          <div key={key} role="group" aria-label={nombre} className="flex flex-col gap-2">
            <Interruptor
              nombre={nombre}
              estado={dia.abierto ? "Abierto" : "Cerrado"}
              activo={dia.abierto}
              onChange={(abierto) => cambiar(key, abierto ? { abierto, apertura: dia.apertura ?? "09:00", cierre: dia.cierre ?? "18:00" } : { abierto })}
            />
            {dia.abierto && (
              <div className="grid grid-cols-2 gap-3">
                <Selector etiqueta="Abre" value={dia.apertura ?? ""} onChange={(e) => cambiar(key, { apertura: e.target.value })}>
                  {opciones(dia.apertura).map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </Selector>
                <Selector etiqueta="Cierra" error={error !== null} value={dia.cierre ?? ""} onChange={(e) => cambiar(key, { cierre: e.target.value })}>
                  {opciones(dia.cierre).map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </Selector>
              </div>
            )}
            {error && <MensajeError>{error}</MensajeError>}
            {key === "lunes" && dia.abierto && (
              <div className="mt-1 flex">
                <BotonAlta type="button" variante="secundario" onClick={copiarLunes} className="min-h-10! flex-none! px-4! text-sm!">
                  Copiar el lunes a los demás días abiertos
                </BotonAlta>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
