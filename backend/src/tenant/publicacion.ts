import {
  ALTA_PASO_AVISOS,
  ALTA_PASO_COBRO,
  ALTA_PASO_MARCA,
  ALTA_PASO_PLAN,
  ALTA_PASO_VENTA,
  TITULO_PASO,
} from '../common/alta-pasos';
import { DIAS_SEMANA, type HorarioSemana } from '../common/horario';
import { tarjetaDisponible } from '../common/metodos-pago';

export const CODIGO_FALTAN_PASOS = 'FALTAN_PASOS';

export const SELECT_REQUISITOS = {
  estadoTienda: true,
  tipoStorefront: true,
  pasoAlta: true,
  horarioAtencion: true,
  aceptaEfectivo: true,
  aceptaTarjeta: true,
  stripeAccountId: true,
  stripeChargesEnabled: true,
} as const;

export interface RequisitosTienda {
  pasoAlta: number | null;
  horarioAtencion: unknown;
  aceptaEfectivo: boolean;
  aceptaTarjeta: boolean;
  stripeAccountId: string | null;
  stripeChargesEnabled: boolean;
}

export interface PasoFaltante {
  paso: number;
  titulo: string;
}

/**
 * Lo imprescindible para publicar una tienda de menudeo: los pasos del alta sin completar y, aunque ya no haya alta en curso,
 * al menos un día abierto y un método de pago que de verdad funcione.
 */
export function faltantesParaPublicar(t: RequisitosTienda): PasoFaltante[] {
  const faltan = new Set<number>();
  if (t.pasoAlta != null)
    for (const paso of [
      ALTA_PASO_MARCA,
      ALTA_PASO_VENTA,
      ALTA_PASO_COBRO,
      ALTA_PASO_AVISOS,
      ALTA_PASO_PLAN,
    ])
      if (t.pasoAlta <= paso) faltan.add(paso);
  const horario = t.horarioAtencion as HorarioSemana | null;
  if (!DIAS_SEMANA.some((d) => horario?.[d]?.abierto))
    faltan.add(ALTA_PASO_VENTA);
  if (!t.aceptaEfectivo && !tarjetaDisponible(t)) faltan.add(ALTA_PASO_COBRO);
  return [...faltan]
    .sort((a, b) => a - b)
    .map((paso) => ({ paso, titulo: TITULO_PASO[paso] }));
}
