import {
  fechaEnMexico,
  instanteEnMexico,
  sumarDiasFecha,
} from '../common/horario';

/**
 * Reglas puras de las compras de paquete (docs/gimnasio.md, «Compras y saldo»). No tocan la base: reciben las compras de UN socio
 * y la hora, y dicen cuál es la activa, cuál está en cola y en qué estado queda el socio. La cola entra al leer o al escribir
 * (nunca por un proceso programado): `promocion` dice qué compra en cola ya tocaba empezar.
 */

/** Los días «Por vencer»: faltan 7 o menos, contando hoy como un día. */
export const DIAS_POR_VENCER = 7;

export interface CompraBase {
  id: string;
  /** Lo guardado: la vigencia y la cola se calculan. */
  estado: 'CONFIRMADA' | 'DESHECHA' | 'ANULADA';
  /** Día 1 de la vigencia («YYYY-MM-DD»). null = en cola. */
  inicioDia: string | null;
  vigenciaDias: number;
  clasesTotales: number | null;
  clasesUsadas: number;
  confirmadaAt: Date;
  /** Etapa 5a: la compra es de la clase de prueba (para el estado «Prueba» del socio). */
  esPrueba?: boolean;
  /** Etapa 3a: fin de vigencia ampliado por clases canceladas por el gimnasio (día incluido). Aparte de `vigenciaDias`. */
  extendidaHasta?: string | null;
}

export type EstadoCompra =
  'CONFIRMADA' | 'EN_COLA' | 'VENCIDA' | 'DESHECHA' | 'ANULADA';

export type EstadoSocio =
  'SIN_PAQUETE' | 'VENCIDO' | 'SIN_CLASES' | 'POR_VENCER' | 'ACTIVO' | 'PRUEBA';

/** Último día (incluido) de la vigencia: el día de activación cuenta como día 1. */
export const finDia = (inicioDia: string, vigenciaDias: number) =>
  sumarDiasFecha(inicioDia, vigenciaDias - 1);

/**
 * Último día (incluido) con la ampliación: el mayor entre el fin normal y `extendidaHasta`. Es el que usan «vencida», «Por vencer»,
 * «empieza como máximo el …» de la cola y la vigencia que ve el socio.
 */
export const finEfectivo = (
  c: Pick<CompraBase, 'vigenciaDias' | 'extendidaHasta'> & {
    inicioDia: string;
  },
) => {
  const base = finDia(c.inicioDia, c.vigenciaDias);
  return c.extendidaHasta && c.extendidaHasta > base ? c.extendidaHasta : base;
};

/** Primer instante en que ya está vencido: las 00:00 de Ciudad de México del día siguiente al último día. */
export const venceAt = (inicioDia: string, vigenciaDias: number, extendidaHasta?: string | null) =>
  instanteEnMexico(
    sumarDiasFecha(finEfectivo({ inicioDia, vigenciaDias, extendidaHasta }), 1),
    '00:00',
  );

export const agotada = (c: Pick<CompraBase, 'clasesTotales' | 'clasesUsadas'>) =>
  c.clasesTotales !== null && c.clasesUsadas >= c.clasesTotales;

/** Días que le quedan, contando hoy como un día (el último día vale 1). */
export function diasRestantes(fin: string, hoy: string) {
  return (
    Math.round(
      (Date.parse(`${fin}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) /
        86_400_000,
    ) + 1
  );
}

export interface VistaCompra {
  id: string;
  estado: EstadoCompra;
  /** Con la cola ya promovida, es el día que le tocó. */
  inicioDia: string | null;
  finDia: string | null;
}

export interface Resolucion {
  /**
   * La que se muestra y se cobra primero: la vigente más antigua con clases; si ninguna tiene, la vigente más reciente
   * (aunque ya no tenga clases).
   */
  activa: (CompraBase & { inicioDia: string }) | null;
  /** Todas las vigentes (empezaron y no han vencido), de la más antigua a la más reciente. */
  vigentes: (CompraBase & { inicioDia: string })[];
  enCola: CompraBase | null;
  /** La última que empezó, vigente o vencida (para mostrar algo del socio vencido). */
  ultima: (CompraBase & { inicioDia: string }) | null;
  /** Alguna compra confirmada que ya venció. */
  hayVencidas: boolean;
  /** La compra en cola que ya debía empezar, y el día 1 que le toca. Quien escribe la guarda. */
  promocion: { id: string; inicioDia: string } | null;
  estadoDe: (id: string) => VistaCompra | null;
}

export function resolverCompras(
  compras: CompraBase[],
  ahora: Date,
): Resolucion {
  const hoy = fechaEnMexico(ahora);
  const confirmadas = compras
    .filter((c) => c.estado === 'CONFIRMADA')
    .sort(
      (a, b) =>
        a.confirmadaAt.getTime() - b.confirmadaAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  // Las que ya empezaron, de la más antigua a la más reciente por su día 1 (la hora de confirmación solo desempata).
  let iniciadas = confirmadas
    .filter((c): c is CompraBase & { inicioDia: string } => c.inicioDia !== null)
    .sort(
      (a, b) =>
        a.inicioDia.localeCompare(b.inicioDia) ||
        a.confirmadaAt.getTime() - b.confirmadaAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  let enCola = confirmadas.find((c) => c.inicioDia === null) ?? null;
  const vencida = (c: CompraBase & { inicioDia: string }) =>
    ahora >= venceAt(c.inicioDia, c.vigenciaDias, c.extendidaHasta);

  // La cola empieza cuando ya no queda un paquete vigente con clases: todos vencieron o se agotaron, lo que pase primero.
  let promocion: Resolucion['promocion'] = null;
  if (enCola) {
    const vigentesAhora = iniciadas.filter((c) => !vencida(c));
    let inicio: string | null = null;
    if (iniciadas.length === 0) inicio = hoy;
    // Venció el último: empieza el día siguiente a su último día (con la ampliación), aunque ya haya pasado.
    else if (vigentesAhora.length === 0)
      inicio = sumarDiasFecha(
        iniciadas.map((c) => finEfectivo(c)).sort().at(-1)!,
        1,
      );
    // Todos los vigentes se agotaron antes de vencer: empieza hoy.
    else if (vigentesAhora.every(agotada)) inicio = hoy;
    if (inicio !== null) {
      promocion = { id: enCola.id, inicioDia: inicio };
      iniciadas = [...iniciadas, { ...enCola, inicioDia: inicio }];
      enCola = null;
    }
  }

  const vigentes = iniciadas.filter((c) => !vencida(c));
  const activa =
    vigentes.find((c) => !agotada(c)) ?? vigentes[vigentes.length - 1] ?? null;
  const hayVencidas = iniciadas.some(vencida);

  const estadoDe = (id: string): VistaCompra | null => {
    const c = compras.find((x) => x.id === id);
    if (!c) return null;
    if (c.estado !== 'CONFIRMADA')
      return { id, estado: c.estado, inicioDia: c.inicioDia, finDia: null };
    if (enCola && enCola.id === id)
      return { id, estado: 'EN_COLA', inicioDia: null, finDia: null };
    const inicio = iniciadas.find((x) => x.id === id)?.inicioDia ?? null;
    if (inicio === null)
      return { id, estado: 'EN_COLA', inicioDia: null, finDia: null };
    const fin = finEfectivo({ ...c, inicioDia: inicio });
    return {
      id,
      estado:
        ahora >= venceAt(inicio, c.vigenciaDias, c.extendidaHasta)
          ? 'VENCIDA'
          : 'CONFIRMADA',
      inicioDia: inicio,
      finDia: fin,
    };
  };

  const ultima = iniciadas[iniciadas.length - 1] ?? null;
  return { activa, vigentes, enCola, ultima, hayVencidas, promocion, estadoDe };
}

/** Estado del socio, calculado. Prioridad dentro de una compra: Vencido, Sin clases, Por vencer, Activo. */
export function estadoDelSocio(
  res: Resolucion,
  ahora: Date,
  /** Etapa 3a: «Sin clases» solo si el saldo es 0 y no le quedan reservaciones por venir. */
  tieneReservasPorVenir = false,
): EstadoSocio {
  const { activa } = res;
  if (activa) {
    if (agotada(activa) && !tieneReservasPorVenir) return 'SIN_CLASES';
    // Etapa 5a: con la clase de prueba vigente y con saldo, el socio está en «Prueba» (se calcula, no se guarda).
    if (activa.esPrueba) return 'PRUEBA';
    const fin = finEfectivo(activa);
    return diasRestantes(fin, fechaEnMexico(ahora)) <= DIAS_POR_VENCER
      ? 'POR_VENCER'
      : 'ACTIVO';
  }
  return res.hayVencidas ? 'VENCIDO' : 'SIN_PAQUETE';
}

export type Decision =
  { tipo: 'ACTIVAR'; inicioDia: string } | { tipo: 'COLA' } | { tipo: 'RECHAZAR' };

/**
 * Qué pasa con una compra nueva. Sin paquete, o con el activo vencido o sin clases: se activa hoy (día 1). Con un activo
 * vigente y con clases: queda en cola; si ya hay una en cola, se rechaza.
 */
export function decidirCompra(res: Resolucion, ahora: Date): Decision {
  const usable = res.vigentes.some((c) => !agotada(c));
  if (!usable) return { tipo: 'ACTIVAR', inicioDia: fechaEnMexico(ahora) };
  return res.enCola ? { tipo: 'RECHAZAR' } : { tipo: 'COLA' };
}
