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
}

export type EstadoCompra =
  'CONFIRMADA' | 'EN_COLA' | 'VENCIDA' | 'DESHECHA' | 'ANULADA';

export type EstadoSocio =
  'SIN_PAQUETE' | 'VENCIDO' | 'SIN_CLASES' | 'POR_VENCER' | 'ACTIVO';

/** Último día (incluido) de la vigencia: el día de activación cuenta como día 1. */
export const finDia = (inicioDia: string, vigenciaDias: number) =>
  sumarDiasFecha(inicioDia, vigenciaDias - 1);

/** Primer instante en que ya está vencido: las 00:00 de Ciudad de México del día siguiente al último día. */
export const venceAt = (inicioDia: string, vigenciaDias: number) =>
  instanteEnMexico(sumarDiasFecha(inicioDia, vigenciaDias), '00:00');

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
  /** La que está vigente (aunque ya no tenga clases). */
  activa: (CompraBase & { inicioDia: string }) | null;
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
    ahora >= venceAt(c.inicioDia, c.vigenciaDias);

  // La cola empieza cuando el activo vence o se agota, lo que pase primero.
  let promocion: Resolucion['promocion'] = null;
  if (enCola) {
    const previa = iniciadas[iniciadas.length - 1] ?? null;
    let inicio: string | null = null;
    if (!previa) inicio = hoy;
    // Venció: empieza el día siguiente a su último día (aunque ya haya pasado).
    else if (vencida(previa))
      inicio = sumarDiasFecha(finDia(previa.inicioDia, previa.vigenciaDias), 1);
    // Se agotó antes de vencer: empieza hoy.
    else if (agotada(previa)) inicio = hoy;
    if (inicio !== null) {
      promocion = { id: enCola.id, inicioDia: inicio };
      iniciadas = [...iniciadas, { ...enCola, inicioDia: inicio }];
      enCola = null;
    }
  }

  const vigentes = iniciadas.filter((c) => !vencida(c));
  const activa = vigentes[vigentes.length - 1] ?? null;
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
    const fin = finDia(inicio, c.vigenciaDias);
    return {
      id,
      estado: ahora >= venceAt(inicio, c.vigenciaDias) ? 'VENCIDA' : 'CONFIRMADA',
      inicioDia: inicio,
      finDia: fin,
    };
  };

  const ultima = iniciadas[iniciadas.length - 1] ?? null;
  return { activa, enCola, ultima, hayVencidas, promocion, estadoDe };
}

/** Estado del socio, calculado. Prioridad dentro de una compra: Vencido, Sin clases, Por vencer, Activo. */
export function estadoDelSocio(res: Resolucion, ahora: Date): EstadoSocio {
  const { activa } = res;
  if (activa) {
    if (agotada(activa)) return 'SIN_CLASES';
    const fin = finDia(activa.inicioDia, activa.vigenciaDias);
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
  const usable = res.activa !== null && !agotada(res.activa);
  if (!usable) return { tipo: 'ACTIVAR', inicioDia: fechaEnMexico(ahora) };
  return res.enCola ? { tipo: 'RECHAZAR' } : { tipo: 'COLA' };
}
