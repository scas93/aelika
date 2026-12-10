import { ReglaPlantillaVariableFuente } from '../../generated/prisma/enums';

/**
 * Forma de un elemento de `Regla.plantillaVariables` (ver comentario del
 * campo en schema.prisma). Sin DTO/class-validator todavía — mismo motivo
 * que FiltroCondicion (Etapa 1): esta etapa no expone ningún endpoint que
 * lo reciba desde afuera, solo lo consume ReglaEnvioService.
 */
export interface PlantillaVariable {
  posicion: number;
  fuente: ReglaPlantillaVariableFuente;
  valor: string;
}

/**
 * Línea de producto tal como la necesita "Resumen de productos" — mismo
 * shape para Order (OrderItem) y PedidoB2b (PedidoB2bItem), aunque cada uno
 * lo obtenga de un campo de cantidad distinto (`cantidad` vs
 * `cantidadTotal`, ver los callers en OrdersService/PedidosB2bService).
 */
export interface ItemPedidoContexto {
  nombreProducto: string;
  cantidad: number;
}

interface PedidoContextoBase {
  folio: string;
  // Decimal de Prisma — se formatea con plantilla-variable-formato.formatDinero,
  // nunca se opera aritméticamente aquí.
  total: unknown;
  // Valor crudo del enum (EstadoPedido | PedidoB2bEstado) — CATALOGO_VARIABLES
  // lo traduce a texto humano según `origen`.
  estatus: string;
  createdAt: Date;
  items: ItemPedidoContexto[];
}

/**
 * Campos exclusivos de Order (menudeo) — PedidoB2b no tiene tipo de
 * entrega/dirección/método de pago propio (ver auditoría del catálogo de
 * variables). CATALOGO_VARIABLES restringe las variables que los usan a
 * `origen: 'ORDER'`.
 */
export interface PedidoContextoOrder extends PedidoContextoBase {
  origen: 'ORDER';
  metodoEntrega: string;
  direccionCalle: string | null;
  direccionNumero: string | null;
  direccionColonia: string | null;
  metodoPago: string;
  horaRecogidaTipo: 'LO_ANTES_POSIBLE' | 'HORA_ESPECIFICA';
  /** "HH:mm" */
  horaRecogida: string | null;
  /** "YYYY-MM-DD" (America/Mexico_City); null en pedidos anteriores a las reglas de entrega = día de creación. */
  fechaEntrega: string | null;
}

export interface PedidoContextoPedidoB2b extends PedidoContextoBase {
  origen: 'PEDIDO_B2B';
}

/**
 * Datos del pedido que disparó el envío — solo lo construye
 * ReglaEventoPedidoService (trigger EVENTO_PEDIDO), a partir del Order/
 * PedidoB2b ya actualizado en OrdersService.avanzar /
 * PedidosB2bService.avanzar/marcarPagado. Se pasa explícito a
 * ReglaEnvioService.enviar en vez de que el servicio vuelva a consultar el
 * pedido por su cuenta, porque eso lo obligaría a saber si viene de Order o
 * PedidoB2b — mezclando responsabilidades que hoy no tiene.
 */
/**
 * Reserva de hotel que disparó el envío (trigger RESERVA_AUTOMATICA). Cumple PedidoContextoBase solo para encajar en la
 * unión (`estatus` va vacío, `items` vacío): las variables de pedido B2C/B2B se rechazan aquí (ver `restriccion`).
 * `folio` = número de reserva del PMS. `enlaceCheckin` lleva un token personal: nunca se escribe en logs.
 */
export interface PedidoContextoReserva extends PedidoContextoBase {
  origen: 'RESERVA';
  checkIn: Date;
  checkOut: Date;
  adultos: number;
  ninos: number;
  habitaciones: string | null;
  enlaceCheckin: string | null;
  /**
   * Nombre guardado en la propia reserva (`Order.clienteNombre`), no el del Cliente (que se sobrescribe por teléfono).
   * Opcional para no obligar a otros constructores del contexto; ausente = sin nombre. Nunca se escribe en logs.
   */
  nombreHuesped?: string | null;
}

/**
 * Semana siguiente a la que se refiere un recordatorio semanal de pedido (trigger RECORDATORIO_SEMANAL_PEDIDO). Fechas de
 * calendario (UTC a medianoche, como las columnas @db.Date): lunes y domingo. No hereda de PedidoContextoBase: no hay pedido.
 */
export interface PedidoContextoSemana {
  origen: 'SEMANA';
  semanaInicio: Date;
  semanaFin: Date;
}

export type PedidoContexto = PedidoContextoOrder | PedidoContextoPedidoB2b | PedidoContextoReserva | PedidoContextoSemana;
