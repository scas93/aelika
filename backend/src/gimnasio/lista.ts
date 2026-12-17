import { fechaEnMexico, instanteEnMexico, sumarDiasFecha } from '../common/horario';

/**
 * Reglas puras del pase de lista (docs/gimnasio.md, «Lista de asistencia»). No tocan la base. Todo día es «el día de la clase en hora
 * de Ciudad de México» y el corte se calcula con `Intl`, nunca con un desfase fijo.
 *
 * Una lista está cerrada si alguien la cerró (`listaCerradaAt`) o si ya pasó su corte. Esa es LA función: pantallas, reglas, el
 * servicio de cierre y los reportes preguntan aquí; el servicio por hora solo guarda el resultado.
 */

/** Se puede marcar desde 1 hora antes de que empiece la clase. */
export const MINUTOS_ANTES_PARA_MARCAR = 60;
/** Hora de Ciudad de México a la que se cierran solas las listas. */
export const HORA_DE_CORTE = '03:00';

export interface ClaseConLista {
  inicio: Date;
  canceladaAt: Date | null;
  listaCerradaAt: Date | null;
  listaReabiertaAt: Date | null;
}

/** Primera 3 am (hora de Ciudad de México) estrictamente después de `instante`. */
export function primeraTresAmDespuesDe(instante: Date): Date {
  const hoy = fechaEnMexico(instante);
  const hoyATres = instanteEnMexico(hoy, HORA_DE_CORTE);
  return instante < hoyATres
    ? hoyATres
    : instanteEnMexico(sumarDiasFecha(hoy, 1), HORA_DE_CORTE);
}

/**
 * Cuándo se cierra sola la lista: las 3 am del día siguiente a la clase, o, si se reabrió después, la primera 3 am posterior a
 * reabrirla (el mayor de los dos). Una clase de la 01:00 del día D cierra a las 03:00 del día D+1: sigue abierta casi 26 horas.
 */
export function corteDeLista(
  clase: Pick<ClaseConLista, 'inicio' | 'listaReabiertaAt'>,
): Date {
  const original = instanteEnMexico(
    sumarDiasFecha(fechaEnMexico(clase.inicio), 1),
    HORA_DE_CORTE,
  );
  if (!clase.listaReabiertaAt) return original;
  const trasReabrir = primeraTresAmDespuesDe(clase.listaReabiertaAt);
  return trasReabrir > original ? trasReabrir : original;
}

/** ¿La lista cuenta como cerrada ahora? Una clase cancelada no tiene lista. */
export function listaCerrada(clase: ClaseConLista, ahora: Date): boolean {
  if (clase.listaCerradaAt) return true;
  return ahora >= corteDeLista(clase);
}

/** ¿Pasó el corte sin que nadie guardara el cierre? Es lo que el servicio por hora se encarga de guardar. */
export const cierrePendiente = (clase: ClaseConLista, ahora: Date) =>
  !clase.canceladaAt && !clase.listaCerradaAt && ahora >= corteDeLista(clase);

export type EstadoLista = 'SIN_LISTA' | 'NO_ABIERTA' | 'ABIERTA' | 'CERRADA';

/**
 * En qué punto está la lista: SIN_LISTA (clase cancelada), NO_ABIERTA (falta más de 1 hora para la clase), ABIERTA o CERRADA.
 */
export function estadoDeLista(clase: ClaseConLista, ahora: Date): EstadoLista {
  if (clase.canceladaAt) return 'SIN_LISTA';
  if (listaCerrada(clase, ahora)) return 'CERRADA';
  return ahora.getTime() >= clase.inicio.getTime() - MINUTOS_ANTES_PARA_MARCAR * 60_000
    ? 'ABIERTA'
    : 'NO_ABIERTA';
}

export type Asistencia = 'ASISTIO' | 'NO_ASISTIO';
export type OrigenDeMarca = 'PERSONA' | 'SISTEMA';

export interface MarcaDeReservacion {
  asistencia: Asistencia | null;
  marcadaPor: OrigenDeMarca | null;
}

/**
 * La asistencia que se ve: la guardada o, si la lista ya cerró (por corte) y nadie guardó todavía el cierre, «No asistió» puesto
 * por el sistema. Así lo que ve la pantalla es lo mismo antes y después de que el servicio guarde el cierre.
 */
export function marcaEfectiva(
  r: MarcaDeReservacion,
  cerrada: boolean,
): MarcaDeReservacion {
  if (r.asistencia) return r;
  return cerrada
    ? { asistencia: 'NO_ASISTIO', marcadaPor: 'SISTEMA' }
    : { asistencia: null, marcadaPor: null };
}

export interface Conteo {
  total: number;
  asistieron: number;
  noAsistieron: number;
  sinMarcar: number;
}

export function contar(marcas: MarcaDeReservacion[]): Conteo {
  let asistieron = 0;
  let noAsistieron = 0;
  for (const m of marcas) {
    if (m.asistencia === 'ASISTIO') asistieron++;
    else if (m.asistencia === 'NO_ASISTIO') noAsistieron++;
  }
  return {
    total: marcas.length,
    asistieron,
    noAsistieron,
    sinMarcar: marcas.length - asistieron - noAsistieron,
  };
}

/**
 * ¿Qué clases puede tocar este rol? El Operador, solo las de hoy y las de ayer (el caso entre las 00:00 y las 3 am); Gerente y
 * Dueño, cualquier día.
 */
export function diaPermitido(
  rol: string,
  diaClase: string,
  hoy: string,
): boolean {
  if (rol !== 'OPERADOR') return true;
  return diaClase === hoy || diaClase === sumarDiasFecha(hoy, -1);
}

export type CodigoLista =
  | 'LISTA_CERRADA'
  | 'LISTA_ABIERTA'
  | 'LISTA_NO_ABIERTA'
  | 'CLASE_NO_EMPIEZA'
  | 'CLASE_CANCELADA';

export interface ErrorDeLista {
  codigo: CodigoLista;
  mensaje: string;
}

/** Marcar, agregar o quitar: solo con la lista abierta (desde 1 hora antes y hasta el corte). null = se puede. */
export function exigirListaAbierta(
  clase: ClaseConLista,
  ahora: Date,
): ErrorDeLista | null {
  const estado = estadoDeLista(clase, ahora);
  if (estado === 'SIN_LISTA')
    return { codigo: 'CLASE_CANCELADA', mensaje: 'Esta clase está cancelada: no tiene lista.' };
  if (estado === 'CERRADA')
    return {
      codigo: 'LISTA_CERRADA',
      mensaje: 'La lista está cerrada. Reábrela para hacer cambios.',
    };
  if (estado === 'NO_ABIERTA')
    return {
      codigo: 'LISTA_NO_ABIERTA',
      mensaje: 'La lista se abre 1 hora antes de que empiece la clase.',
    };
  return null;
}

/** «Cerrar lista» a mano: solo cuando la clase ya empezó (cerrar antes marcaría «No asistió» a todos). */
export function exigirPuedeCerrar(
  clase: ClaseConLista,
  ahora: Date,
): ErrorDeLista | null {
  if (clase.canceladaAt)
    return { codigo: 'CLASE_CANCELADA', mensaje: 'Esta clase está cancelada: no tiene lista.' };
  if (listaCerrada(clase, ahora))
    return { codigo: 'LISTA_CERRADA', mensaje: 'La lista ya está cerrada.' };
  if (clase.inicio > ahora)
    return {
      codigo: 'CLASE_NO_EMPIEZA',
      mensaje: 'La lista se puede cerrar cuando la clase ya empezó.',
    };
  return null;
}
