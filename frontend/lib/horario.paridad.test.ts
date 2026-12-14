// La regla de fecha y hora vive dos veces: en el servidor (manda) y en la tienda (qué opciones enseña). Estas pruebas
// importan el código real del servidor y comparan ambas sobre las combinaciones que permite el alta.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isAbiertoAhora, validarEntregaProgramada } from "../../backend/src/common/horario";
import type { DiaSemana, HorarioSemana } from "./api";
import {
  diasDisponibles,
  duracionesDisponibles,
  fechaActualMexico,
  horaActualMexico,
  horasDisponiblesParaFecha,
  MARGEN_MINIMO_MINUTOS,
  sumarDiasFecha,
  sumarMinutos,
} from "./horario";

const DIAS: DiaSemana[] = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
const semana = (abiertos: DiaSemana[], apertura = "09:00", cierre = "18:00") =>
  Object.fromEntries(
    DIAS.map((d) => [d, abiertos.includes(d) ? { abierto: true, apertura, cierre } : { abierto: false, apertura: null, cierre: null }]),
  ) as HorarioSemana;

const ANTICIPACIONES = [0, 120, 240, 1440, 2880];
const HORIZONTES = [7, 15, 30];
const HORARIOS = [
  ...DIAS.map((d) => semana([d])), // un solo día abierto: el caso más estrecho
  semana(DIAS.slice(0, 6)),
  semana(DIAS),
  semana(["lunes"], "09:00", "10:00"),
  semana(["sabado", "domingo"], "05:00", "23:00"),
  semana(["viernes"], "22:00", "23:00"),
];
// Cada 12 h 13 min durante una semana completa (hora de México = UTC-6), más los bordes del día.
const INSTANTES = [
  ...Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 9, 5, 13, 0) + i * 733 * 60_000)),
  ...["2026-10-05T05:59:00Z", "2026-10-05T15:00:00Z", "2026-10-05T23:45:00Z", "2026-10-06T00:00:00Z", "2026-12-31T23:30:00Z"].map((x) => new Date(x)),
];

const aceptaServidor = (horario: HorarioSemana, fecha: string, hora: string, anticipacion: number, diasMax: number, now: Date) => {
  try {
    validarEntregaProgramada(horario, { fecha, hora }, { anticipacionMinutos: anticipacion, diasMaxAgendar: diasMax, margenMinutos: MARGEN_MINIMO_MINUTOS }, now);
    return true;
  } catch {
    return false;
  }
};
const MEDIAS_HORAS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

describe("tienda y servidor aplican las mismas reglas de fecha y hora", () => {
  it("el margen mínimo es el mismo", () => {
    const servidor = readFileSync(resolve(__dirname, "../../backend/src/public/public.service.ts"), "utf8");
    expect(servidor).toContain(`const MARGEN_MINIMO_MINUTOS = ${MARGEN_MINIMO_MINUTOS};`);
  });

  it("toda combinación del alta deja al menos una fecha y hora", () => {
    const sinOpciones: string[] = [];
    for (const horario of HORARIOS)
      for (const anticipacion of ANTICIPACIONES)
        for (const diasMax of HORIZONTES)
          for (const now of INSTANTES)
            if (diasDisponibles(horario, diasMax, Math.max(MARGEN_MINIMO_MINUTOS, anticipacion), now).length === 0)
              sinOpciones.push(`${DIAS.filter((d) => horario[d].abierto)} ant=${anticipacion} dias=${diasMax} ${now.toISOString()}`);
    expect(sinOpciones).toEqual([]);
  }, 60_000);

  // La comparación hora por hora es cara (el servidor formatea fechas en cada llamada): horizonte de 7 días y, aparte,
  // los de 15 y 30 solo en sus bordes.
  it("lo que la tienda ofrece es exactamente lo que el servidor acepta", () => {
    const distintos: string[] = [];
    const muestra = [HORARIOS[0], HORARIOS[6], HORARIOS[7], HORARIOS[9], HORARIOS[11]];
    for (const horario of muestra) {
      for (const anticipacion of ANTICIPACIONES) {
        const minutos = Math.max(MARGEN_MINIMO_MINUTOS, anticipacion);
        for (const now of INSTANTES.filter((_, i) => i % 3 === 0)) {
          const diasMax = 7;
          const dias = diasDisponibles(horario, diasMax, minutos, now);
          const ofrecidas = dias.flatMap((d) => horasDisponiblesParaFecha(horario, d.fecha, minutos, now).map((h) => `${d.fecha} ${h}`));
          // Se revisa antes de hoy y más allá del horizonte para detectar que el servidor no acepte de más.
          const hoy = fechaActualMexico(now);
          const aceptadas: string[] = [];
          for (let i = -1; i <= diasMax + 4; i++) {
            const fecha = sumarDiasFecha(hoy, i);
            const dia = horario[DIAS[(new Date(`${fecha}T12:00:00Z`).getUTCDay() + 6) % 7]];
            const [desde, hasta] = dia.abierto ? [dia.apertura!, dia.cierre!] : ["09:00", "10:00"];
            // Desde una hora antes de abrir hasta la hora de cierre inclusive.
            for (const hora of MEDIAS_HORAS.filter((h) => h >= sumarMinutos(desde, -60) && h <= hasta))
              if (aceptaServidor(horario, fecha, hora, anticipacion, diasMax, now)) aceptadas.push(`${fecha} ${hora}`);
          }
          if (ofrecidas.join() !== aceptadas.join()) distintos.push(`ant=${anticipacion} ${now.toISOString()}`);
        }
      }
    }
    expect(distintos).toEqual([]);
  }, 60_000);

  it.each(HORIZONTES)("con horizonte de %i días, el último día ofrecido es el último que el servidor acepta", (diasMax) => {
    const horario = semana(DIAS);
    for (const anticipacion of ANTICIPACIONES) {
      const now = new Date("2026-10-07T16:00:00Z");
      const ultimo = diasDisponibles(horario, diasMax, Math.max(MARGEN_MINIMO_MINUTOS, anticipacion), now).at(-1)!.fecha;
      expect(aceptaServidor(horario, ultimo, "12:00", anticipacion, diasMax, now)).toBe(true);
      expect(aceptaServidor(horario, sumarDiasFecha(ultimo, 1), "12:00", anticipacion, diasMax, now)).toBe(false);
    }
  });

  it("los días cerrados se rechazan y «recoger en X minutos» también lo acepta el servidor", () => {
    const horario = semana(DIAS.slice(0, 6));
    expect(aceptaServidor(horario, "2026-10-11", "12:00", 0, 30, new Date("2026-10-05T16:00:00Z"))).toBe(false); // domingo
    // Solo con el negocio abierto: cerrado, el checkout no llega a ofrecer nada.
    const abiertos = INSTANTES.filter((now) => isAbiertoAhora(horario, now));
    expect(abiertos.length).toBeGreaterThan(0);
    for (const now of abiertos) {
      for (const d of duracionesDisponibles(horario, MARGEN_MINIMO_MINUTOS, now)) {
        const hora = sumarMinutos(horaActualMexico(now), d);
        expect(aceptaServidor(horario, fechaActualMexico(now), hora, 0, 0, now)).toBe(true);
      }
    }
  });
});
