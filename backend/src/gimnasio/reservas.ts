import {
  fechaEnMexico,
  sumarDiasFecha,
} from '../common/horario';
import {
  agotada,
  finEfectivo,
  type CompraBase,
} from './compras';

/**
 * Reglas puras de las reservaciones (docs/gimnasio.md, «Reservaciones»). No tocan la base: reciben fechas, horas y compras y
 * dicen qué se puede hacer. Todo día es «el día de la clase en hora de Ciudad de México» (una clase a las 23:30 del 31 es del 31
 * aunque en UTC ya sea 1 de enero).
 */

/** Se puede reservar desde hoy y hasta 7 días naturales después (8 días en total). */
export const DIAS_DE_VENTANA = 7;
/** La vigencia ampliada llega hasta el final del 7.º día después de la clase cancelada. */
export const DIAS_DE_AMPLIACION = 7;

export type CodigoReserva =
  | 'CLASE_CANCELADA'
  | 'CLASE_EMPEZADA'
  | 'FUERA_DE_VENTANA'
  | 'SIN_PAQUETE'
  | 'CLASE_FUERA_DE_VIGENCIA'
  | 'SIN_SALDO';

export interface ErrorDeReserva {
  codigo: CodigoReserva;
  mensaje: string;
}

/** Día de calendario de la clase, en hora de Ciudad de México. */
export const diaDeClase = (inicio: Date) => fechaEnMexico(inicio);

/** Último día en que hoy permite reservar. */
export const ultimoDiaReservable = (hoy: string) =>
  sumarDiasFecha(hoy, DIAS_DE_VENTANA);

/** ¿La clase está dentro de la ventana de reserva? null = sí. */
export function verificarVentana(
  clase: { inicio: Date; canceladaAt: Date | null },
  ahora: Date,
): ErrorDeReserva | null {
  if (clase.canceladaAt)
    return { codigo: 'CLASE_CANCELADA', mensaje: 'Esta clase está cancelada.' };
  if (clase.inicio <= ahora)
    return {
      codigo: 'CLASE_EMPEZADA',
      mensaje: 'Esta clase ya empezó: ya no se puede reservar.',
    };
  if (diaDeClase(clase.inicio) > ultimoDiaReservable(fechaEnMexico(ahora)))
    return {
      codigo: 'FUERA_DE_VENTANA',
      mensaje: `Solo se puede reservar con ${DIAS_DE_VENTANA} días de anticipación.`,
    };
  return null;
}

export type Cobrable = CompraBase & { inicioDia: string };

/**
 * A qué paquete se le cobra la clase: el más antiguo (por día 1) de los vigentes con clases cuya vigencia, con la ampliación,
 * llega al día de la clase. Si no hay, el error dice por qué y, si ayuda, cuándo podrá reservar.
 */
export function elegirPaquete(
  vigentes: Cobrable[],
  enCola: CompraBase | null,
  diaClase: string,
  /** Último día de los vigentes (con ampliación) + 1: cuándo empieza como máximo la cola. */
  textoFecha: (fecha: string) => string,
  /** A quién va dirigido el texto: al personal (de la persona) o al propio socio. */
  para: 'PANEL' | 'SOCIO' = 'PANEL',
): { compra: Cobrable } | { error: ErrorDeReserva } {
  const conSaldo = vigentes.filter((c) => !agotada(c));
  const cubren = conSaldo
    .filter((c) => finEfectivo(c) >= diaClase)
    .sort(
      (a, b) =>
        a.inicioDia.localeCompare(b.inicioDia) ||
        a.confirmadaAt.getTime() - b.confirmadaAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  if (cubren.length > 0) return { compra: cubren[0] };

  const ultimoFin = vigentes.map((c) => finEfectivo(c)).sort().at(-1) ?? null;
  if (conSaldo.length > 0 && ultimoFin) {
    const inicioCola = () => textoFecha(sumarDiasFecha(ultimoFin, 1));
    if (para === 'SOCIO')
      return {
        error: {
          codigo: 'CLASE_FUERA_DE_VIGENCIA',
          mensaje: `Esta clase es después de que vence tu paquete (${textoFecha(ultimoFin)}).${
            enCola
              ? ` Tu siguiente paquete empieza como máximo el ${inicioCola()}: podrás reservar esta clase cuando empiece, si todavía está dentro de los ${DIAS_DE_VENTANA} días.`
              : ' Para reservarla necesitas un paquete nuevo: cómpralo en recepción.'
          }`,
        },
      };
    const cuando = enCola
      ? ` Su paquete en cola empieza como máximo el ${textoFecha(sumarDiasFecha(ultimoFin, 1))}: podrá reservar esta clase cuando empiece, si todavía cae dentro de los ${DIAS_DE_VENTANA} días.`
      : ' Para reservar esta clase necesita un paquete nuevo.';
    return {
      error: {
        codigo: 'CLASE_FUERA_DE_VIGENCIA',
        mensaje: `Esta clase es después de que vence su paquete (${textoFecha(ultimoFin)}).${cuando}`,
      },
    };
  }
  if (vigentes.length > 0)
    return {
      error: {
        codigo: 'SIN_SALDO',
        mensaje: 'No le quedan clases en su paquete.',
      },
    };
  return {
    error: {
      codigo: 'SIN_PAQUETE',
      mensaje: 'No tiene un paquete vigente. Registra una compra para que pueda reservar.',
    },
  };
}

export type Resultado = 'DEVUELTA' | 'PERDIDA';

export interface DecisionCancelacion {
  resultado: Resultado;
  /** Se perdió por llegar tarde y un Gerente o Dueño la devolvió a mano (con motivo). */
  indulto: boolean;
}

/**
 * Cancelar una reservación. Con `horas` o más de anticipación (el límite exacto cuenta) la clase vuelve al paquete; con menos se
 * pierde. Una reservación de «cancelación libre» siempre se devuelve. Una clase que ya empezó no se cancela. Solo Gerente o
 * Dueño pueden devolverla de todos modos, con motivo; eso lo valida quien llama (aquí `devolver` solo cambia el resultado).
 */
export function decidirCancelacion(
  r: { cancelacionLibre: boolean; clase: { inicio: Date } },
  ahora: Date,
  horas: number,
  devolver: boolean,
): { error: ErrorDeReserva } | DecisionCancelacion {
  if (r.clase.inicio <= ahora)
    return {
      error: {
        codigo: 'CLASE_EMPEZADA',
        mensaje: 'Esta clase ya empezó: ya no se puede cancelar la reservación.',
      },
    };
  if (r.cancelacionLibre) return { resultado: 'DEVUELTA', indulto: false };
  const anticipacion = r.clase.inicio.getTime() - ahora.getTime();
  if (anticipacion >= horas * 3_600_000)
    return { resultado: 'DEVUELTA', indulto: false };
  return devolver
    ? { resultado: 'DEVUELTA', indulto: true }
    : { resultado: 'PERDIDA', indulto: false };
}

/** Fin de vigencia que pide una clase cancelada por el gimnasio: el final del 7.º día después de la clase. */
export const ampliacionPorClase = (diaClase: string) =>
  sumarDiasFecha(diaClase, DIAS_DE_AMPLIACION);

/**
 * Nueva `extendidaHasta` de una compra por una clase cancelada, o null si no hace falta (ya vence igual o después). Con varias
 * clases canceladas manda la fecha mayor. Repetirla da el mismo resultado: es idempotente.
 */
export function ampliarVigencia(
  compra: Pick<CompraBase, 'vigenciaDias' | 'extendidaHasta'> & {
    inicioDia: string;
  },
  diaClase: string,
): string | null {
  const meta = ampliacionPorClase(diaClase);
  return finEfectivo(compra) < meta ? meta : null;
}
