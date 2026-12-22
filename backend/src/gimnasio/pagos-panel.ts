/**
 * Gimnasio, etapa 5b (docs/gimnasio.md, «Pagos y reembolsos»): reglas puras de lo que Pagos muestra de cada cobro. El servicio que
 * lee está en `pagos-panel.service.ts` y el que reembolsa, en `reembolsos-gimnasio.service.ts`.
 */

export type EstadoPagoPanel =
  | 'PAGADO'
  | 'EN_REEMBOLSO'
  | 'REEMBOLSADO'
  | 'REEMBOLSADO_FUERA'
  | 'EN_DISPUTA'
  | 'DISPUTA_PERDIDA'
  | 'ANULADO'
  | 'DESHECHO';

export const ESTADOS_PAGO_PANEL: EstadoPagoPanel[] = [
  'PAGADO',
  'EN_REEMBOLSO',
  'REEMBOLSADO',
  'REEMBOLSADO_FUERA',
  'EN_DISPUTA',
  'DISPUTA_PERDIDA',
  'ANULADO',
  'DESHECHO',
];

/** `REEMBOLSAR` devuelve el dinero; `ANULAR` solo quita el paquete (el dinero ya salió); `REVISAR` reintenta uno sin confirmar. */
export type AccionPago = 'REEMBOLSAR' | 'ANULAR' | 'REVISAR' | null;

export interface CobroEnLinea {
  estado:
    | 'PENDIENTE'
    | 'PAGADO'
    | 'REEMBOLSO_PENDIENTE'
    | 'REEMBOLSADO'
    | 'CANCELADO';
  precio: number;
  reembolsoSolicitadoAt: Date | null;
  reembolsoExternoAt: Date | null;
  reembolsoExternoMonto: number | null;
  disputaEstado: 'ABIERTA' | 'GANADA' | 'PERDIDA' | null;
}

export function estadoDeCobro(c: CobroEnLinea): EstadoPagoPanel {
  // Uno que se devolvió fuera y luego se anuló sigue diciendo «fuera»: no lo pidió nadie desde Aelika.
  if (c.estado === 'REEMBOLSADO')
    return c.reembolsoExternoAt && !c.reembolsoSolicitadoAt
      ? 'REEMBOLSADO_FUERA'
      : 'REEMBOLSADO';
  if (c.disputaEstado === 'ABIERTA') return 'EN_DISPUTA';
  if (c.disputaEstado === 'PERDIDA') return 'DISPUTA_PERDIDA';
  if (c.reembolsoExternoAt) return 'REEMBOLSADO_FUERA';
  if (c.estado === 'REEMBOLSO_PENDIENTE' || c.reembolsoSolicitadoAt)
    return 'EN_REEMBOLSO';
  return 'PAGADO';
}

/** Lo que de este cobro ya volvió al cliente. `perdido` = disputa perdida; no es un reembolso que alguien haya hecho. */
export function devueltoDe(c: CobroEnLinea) {
  const estado = estadoDeCobro(c);
  if (estado === 'REEMBOLSADO') return { reembolsado: c.precio, perdido: 0 };
  if (estado === 'DISPUTA_PERDIDA')
    return { reembolsado: 0, perdido: c.precio };
  if (estado === 'REEMBOLSADO_FUERA')
    return {
      reembolsado: Math.min(c.reembolsoExternoMonto ?? c.precio, c.precio),
      perdido: 0,
    };
  return { reembolsado: 0, perdido: 0 };
}

/** ¿El dinero ya salió completo sin pasar por Aelika? Entonces solo queda anular el paquete, sin pedirle nada a Stripe. */
export const yaSalioElDinero = (c: CobroEnLinea) =>
  c.disputaEstado === 'PERDIDA' ||
  (c.reembolsoExternoAt !== null && (c.reembolsoExternoMonto ?? 0) >= c.precio);

export function accionDeCobro(
  c: CobroEnLinea,
  paqueteActivo: boolean,
): AccionPago {
  if (c.estado !== 'PAGADO' || !paqueteActivo) return null;
  if (c.disputaEstado === 'ABIERTA') return null;
  if (yaSalioElDinero(c)) return 'ANULAR';
  if (c.reembolsoSolicitadoAt) return 'REVISAR';
  return 'REEMBOLSAR';
}

export function totales(
  filas: {
    estado: EstadoPagoPanel;
    monto: number;
    reembolsado: number;
    perdido: number;
  }[],
) {
  // En centavos para no arrastrar errores de punto flotante.
  const c = (n: number) => Math.round(n * 100);
  let cobrado = 0;
  let reembolsado = 0;
  let perdido = 0;
  for (const f of filas) {
    if (f.estado === 'DESHECHO') continue; // fue un error de captura: nunca entró dinero.
    cobrado += c(f.monto);
    reembolsado += c(f.reembolsado);
    perdido += c(f.perdido);
  }
  const txt = (n: number) => (n / 100).toFixed(2);
  return {
    cobrado: txt(cobrado),
    reembolsado: txt(reembolsado),
    perdidoEnDisputas: txt(perdido),
    // Las disputas perdidas las absorbe Aelika y se le cobran al gimnasio aparte (docs/stripe-pagos.md): no restan.
    neto: txt(cobrado - reembolsado),
  };
}
