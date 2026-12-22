import type { EstadoPagoPanel } from "@/lib/api";
import type { BadgeVariant } from "../../_components/Badge";

/** Cómo se llama y se pinta cada estado de un pago (Pagos y la ficha del socio). Page.tsx no puede exportar esto. */
export const ESTADO_PAGO: Record<EstadoPagoPanel, { texto: string; variante: BadgeVariant }> = {
  PAGADO: { texto: "Pagado", variante: "exito" },
  EN_REEMBOLSO: { texto: "En reembolso", variante: "info" },
  REEMBOLSADO: { texto: "Reembolsado", variante: "oscuro" },
  REEMBOLSADO_FUERA: { texto: "Reembolsado fuera de Aelika", variante: "advertencia" },
  EN_DISPUTA: { texto: "En disputa", variante: "advertencia" },
  DISPUTA_PERDIDA: { texto: "Disputa perdida", variante: "peligro" },
  ANULADO: { texto: "Anulado", variante: "oscuro" },
  DESHECHO: { texto: "Deshecho", variante: "neutro" },
};
