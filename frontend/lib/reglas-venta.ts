// Reglas para recoger en tienda que comparten el paso 5 del alta y Ajustes. El servidor las vuelve a validar.
import type { DiaSemana, HorarioDia, HorarioSemana } from "./api";

export const DIAS: { key: DiaSemana; nombre: string }[] = [
  { key: "lunes", nombre: "Lunes" },
  { key: "martes", nombre: "Martes" },
  { key: "miercoles", nombre: "Miércoles" },
  { key: "jueves", nombre: "Jueves" },
  { key: "viernes", nombre: "Viernes" },
  { key: "sabado", nombre: "Sábado" },
  { key: "domingo", nombre: "Domingo" },
];

export const ANTICIPACIONES = [
  { minutos: 120, nombre: "2 horas" },
  { minutos: 240, nombre: "4 horas" },
  { minutos: 1440, nombre: "1 día" },
  { minutos: 2880, nombre: "2 días" },
];
export const ANTICIPACION_INICIAL = 1440;

export const HORIZONTES = [7, 15, 30];
export const HORIZONTE_INICIAL = 7;

/** Solo los horizontes mayores que la anticipación (ambos en días). */
export const horizontesPermitidos = (anticipacionMinutos: number) => HORIZONTES.filter((d) => d * 1440 > anticipacionMinutos);

/** Lunes a sábado de 9:00 a 18:00; domingo cerrado. */
export function horarioInicial(): HorarioSemana {
  return Object.fromEntries(
    DIAS.map(({ key }) => [key, key === "domingo" ? { abierto: false, apertura: null, cierre: null } : { abierto: true, apertura: "09:00", cierre: "18:00" }]),
  ) as HorarioSemana;
}

/** Mensaje del diseño si un día abierto no tiene un rango válido (mismo día, cierre posterior a la apertura). */
export function errorDeDia(dia: HorarioDia): string | null {
  if (!dia.abierto) return null;
  if (!dia.apertura || !dia.cierre) return "Elige la hora de apertura y la de cierre.";
  return dia.cierre > dia.apertura ? null : `El cierre debe ser después de la apertura. Elige una hora posterior a las ${dia.apertura}.`;
}

export const horarioValido = (horario: HorarioSemana) => DIAS.every(({ key }) => !errorDeDia(horario[key]));
