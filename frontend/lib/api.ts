import { dispositivoDe, guardarDispositivo } from "./dispositivo";
import { MSG_LOGO_INVALIDO, type ColorMarca } from "./marca";
import { avisarSesionInvalida, avisarTipoNoSoportado } from "./session";
import { CODIGO_TIPO_NO_SOPORTADO, type TipoConocido } from "./tipos-negocio";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export type Role = "OPERADOR" | "GERENTE" | "DUENO";

export type DiaSemana = "lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo";

export const DIAS_SEMANA: DiaSemana[] = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];

export interface HorarioDia {
  abierto: boolean;
  apertura: string | null;
  cierre: string | null;
}

export type HorarioSemana = Record<DiaSemana, HorarioDia>;

export function horarioSemanaVacio(): HorarioSemana {
  return DIAS_SEMANA.reduce((acc, dia) => {
    acc[dia] = { abierto: false, apertura: null, cierre: null };
    return acc;
  }, {} as HorarioSemana);
}

export interface Session {
  accessToken: string;
  user: {
    id: string;
    tenantId: string;
    email: string;
    rol: Role;
  };
  /** Solo viene con un alta a medias (4 = «Tu marca»). */
  pasoAlta?: number;
}

// Lista extensible a propósito (no un booleano B2B/B2C) — se espera agregar
// más valores en el futuro, ligados a otras verticales de negocio. Ver
// TipoStorefront en el schema de Prisma y dashboard/nav-items.ts, que filtra
// la navegación según este valor.
// `(string & {})`: un valor que este frontend aún no conoce llega sin romper la sesión y se trata como «desconocido» (ver
// lib/tipos-negocio.ts); los tres conocidos conservan su autocompletado.
export type TipoStorefront = TipoConocido | (string & {});

export const TIPOS_STOREFRONT: { value: TipoConocido; label: string; descripcion: string }[] = [
  {
    value: "RETAIL_B2C",
    label: "Retail (B2C)",
    descripcion: "Catálogo público con carrito y pago inmediato al recoger o en línea.",
  },
  {
    value: "RETAIL_B2B",
    label: "Retail (B2B)",
    descripcion: "Pedidos semanales a crédito para negocios que te compran a ti (cafeterías, restaurantes).",
  },
  {
    value: "HOTEL",
    label: "Hotel",
    descripcion: "Reservas importadas de tu sistema de reservas (PMS) para enviar avisos a tus huéspedes. Sin tienda pública.",
  },
];

// Dato de segmentación interna de Aelika (para Aelika Scan, Módulo 5, en
// definición) — distinto de TipoStorefront, que es el canal B2B/B2C que ve
// el cliente final. No se muestra en el storefront público ni al bot.
export type GiroNegocio =
  | "RESTAURANTE"
  | "CAFETERIA"
  | "HOTEL"
  | "RENTA_VACACIONAL"
  | "MAYORISTA"
  | "OTRO"
  // Menudeo dado de alta por el registro en línea (no se elige en Ajustes).
  | "RETAIL";

export const GIROS_NEGOCIO: { value: GiroNegocio; label: string }[] = [
  { value: "RESTAURANTE", label: "Restaurante" },
  { value: "CAFETERIA", label: "Cafetería" },
  { value: "HOTEL", label: "Hotel" },
  { value: "RENTA_VACACIONAL", label: "Renta vacacional" },
  { value: "MAYORISTA", label: "Mayorista" },
  { value: "OTRO", label: "Otro" },
];

export interface RegisterPayload {
  nombreDueno: string;
  email: string;
  password: string;
}

/** Cuenta con correo verificado que todavía no crea su negocio: continúa en `alta.paso`. No es una sesión de panel. */
export interface SesionAlta {
  accessToken: string;
  alta: { paso: number };
}

export const esSesionAlta = (s: Session | SesionAlta): s is SesionAlta => "alta" in s;

export interface LoginPayload {
  email: string;
  password: string;
}

export type EstadoTienda = "BORRADOR" | "PUBLICADA";
export type EstadoCuenta = "EN_PRUEBA" | "ACTIVA" | "PAUSADA";

/**
 * Plan y estado de cuenta del negocio frente a Aelika (solo lectura: lo gestiona el operador de la plataforma). En borrador
 * `pruebaTerminaAt` es null: «si publicas hoy, tu prueba termina el …» se calcula con `pruebaDias` (solo si `pruebaActiva`).
 */
export interface CuentaNegocio {
  plan: { nombre: string; precioMensual: string } | null;
  estado: EstadoCuenta;
  pruebaTerminaAt: string | null;
  pruebaActiva: boolean;
  pruebaDias: number;
}

/** Código del 404 que devuelve la API pública de una tienda que todavía no se publica. */
export const CODIGO_TIENDA_NO_DISPONIBLE = "TIENDA_NO_DISPONIBLE";

export interface CurrentUser {
  id: string;
  nombre: string;
  email: string;
  rol: Role;
  tenantId: string;
  // modulosDesactivados: módulos opcionales apagados para el negocio ("LEALTAD", "CODIGOS_DESCUENTO"); vacío = todo encendido.
  // ubicacion: dirección pública del negocio (para la comanda); viene de /auth/me, que sí pueden leer los 3 roles.
  // estadoTienda / publicadaAt: borrador o publicada y la fecha de la primera publicación (null en negocios anteriores a este campo).
  tenant: {
    nombre: string;
    tipoStorefront: TipoStorefront;
    slug: string;
    modulosDesactivados: string[];
    ubicacion: string | null;
    estadoTienda: EstadoTienda;
    publicadaAt: string | null;
    cuenta: CuentaNegocio;
  };
}

export interface Category {
  id: string;
  tenantId: string;
  nombre: string;
  orden: number;
  activa: boolean;
  _count: { products: number };
}

export interface Product {
  id: string;
  tenantId: string;
  categoryId: string;
  nombre: string;
  descripcion: string | null;
  precio: string;
  fotoUrl: string | null;
  disponible: boolean;
  // ID del producto en el ERP del negocio (opcional, único por negocio).
  erpId: string | null;
}

export interface CreateCategoryPayload {
  nombre: string;
  orden?: number;
  activa?: boolean;
}

export interface UpdateCategoryPayload {
  nombre?: string;
  orden?: number;
  activa?: boolean;
}

export interface CreateProductPayload {
  nombre: string;
  descripcion?: string;
  precio: number;
  categoryId: string;
  fotoUrl?: string;
  disponible?: boolean;
  erpId?: string;
}

export interface UpdateProductPayload {
  nombre?: string;
  descripcion?: string;
  precio?: number;
  categoryId?: string;
  fotoUrl?: string;
  disponible?: boolean;
  // Vacío ('') quita el ID; el servidor lo guarda como null.
  erpId?: string;
}

export interface TeamUser {
  id: string;
  nombre: string;
  email: string;
  rol: Role;
  activo: boolean;
  createdAt: string;
}

export interface CreateUserPayload {
  nombre: string;
  email: string;
  rol: Role;
}

export interface UpdateUserPayload {
  rol?: Role;
  activo?: boolean;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export type PromotionTipo = "DESCUENTO_PRODUCTO" | "COMBO";

export interface DescuentoProductoConfig {
  productId: string;
  tipoDescuento: "porcentaje" | "monto_fijo";
  valor: number;
}

export interface ComboConfig {
  productIds: string[];
  precioCombo: number;
}

export interface Promotion {
  id: string;
  tenantId: string;
  tipo: PromotionTipo;
  config: DescuentoProductoConfig | ComboConfig;
  activa: boolean;
}

export interface CreatePromotionPayload {
  tipo: PromotionTipo;
  config: DescuentoProductoConfig | ComboConfig;
  activa?: boolean;
}

export interface UpdatePromotionPayload {
  activa?: boolean;
  config?: DescuentoProductoConfig | ComboConfig;
}

export type TipoSeleccion = "UNICA" | "MULTIPLE";

export interface ModifierOption {
  id: string;
  tenantId: string;
  modifierGroupId: string;
  nombre: string;
  precioAdicional: string;
  activo: boolean;
}

export interface ModifierGroup {
  id: string;
  tenantId: string;
  nombre: string;
  tipoSeleccion: TipoSeleccion;
  obligatorio: boolean;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
  opciones: ModifierOption[];
}

export interface CreateModifierOptionPayload {
  nombre: string;
  precioAdicional?: number;
  activo?: boolean;
}

export interface CreateModifierGroupPayload {
  nombre: string;
  tipoSeleccion: TipoSeleccion;
  obligatorio?: boolean;
  activo?: boolean;
  opciones?: CreateModifierOptionPayload[];
}

export interface UpdateModifierGroupPayload {
  nombre?: string;
  tipoSeleccion?: TipoSeleccion;
  obligatorio?: boolean;
  activo?: boolean;
}

export interface UpdateModifierOptionPayload {
  nombre?: string;
  precioAdicional?: number;
  activo?: boolean;
}

export interface ProductModifierGroupAssignment {
  productId: string;
  modifierGroupId: string;
  orden: number;
  modifierGroup: ModifierGroup;
}

export interface ProductDetail extends Product {
  category: { id: string; nombre: string };
  modifierGroups: ProductModifierGroupAssignment[];
}

export interface PublicTenantInfo {
  nombre: string;
  tipoStorefront: TipoStorefront;
  logoUrl: string | null;
  // null = el negocio nunca configuró su marca. Un backend anterior no lo manda.
  colorMarca?: ColorMarca | null;
  horarioAtencion: HorarioSemana | null;
  ubicacion: string | null;
  abierto: boolean;
  facturacionModo: FacturacionModo;
  // Whether metodoPago = TARJETA can be offered at checkout — the server
  // re-checks this independently at order creation, this is only a UI hint.
  aceptaTarjeta: boolean;
  // Pago en efectivo («Pagar al recoger/recibir»). Un backend anterior no lo manda: se trata como encendido.
  aceptaEfectivo?: boolean;
  // Mínimo (MXN) que Stripe permite cobrar con tarjeta; solo se exige si el efectivo está apagado.
  minimoTarjeta?: number;
  // Reglas de entrega del negocio — solo para mostrar opciones en el checkout; el servidor las re-valida.
  anticipacionPickupMinutos: number;
  anticipacionDomicilioMinutos: number;
  diasMaxAgendarPickup: number;
  diasMaxAgendarDomicilio: number;
  // Días cerrados (solo menudeo). Hoy cerrado → `abierto` es false. Un backend anterior no los manda.
  diaCerradoHoy?: DiaCerrado | null;
  diasCerrados?: DiaCerrado[];
}

export interface DiaCerrado {
  fecha: string; // YYYY-MM-DD (America/Mexico_City)
  nota: string | null;
}

export interface PublicModifierOption {
  id: string;
  nombre: string;
  precioAdicional: string;
}

export interface PublicModifierGroup {
  id: string;
  nombre: string;
  tipoSeleccion: TipoSeleccion;
  obligatorio: boolean;
  opciones: PublicModifierOption[];
}

export interface PublicProduct {
  id: string;
  nombre: string;
  descripcion: string | null;
  precio: string;
  fotoUrl: string | null;
  disponible: boolean;
  modifierGroups: PublicModifierGroup[];
}

export interface PublicCategory {
  id: string;
  nombre: string;
  products: PublicProduct[];
}

export interface PublicPromotion {
  id: string;
  tipo: PromotionTipo;
  config: DescuentoProductoConfig | ComboConfig;
}

export interface PublicCatalog {
  categories: PublicCategory[];
  promotions: PublicPromotion[];
}

export type HoraRecogidaTipo = "LO_ANTES_POSIBLE" | "HORA_ESPECIFICA";
export type MetodoPago = "EFECTIVO" | "TRANSFERENCIA" | "TARJETA";
export type MetodoEntrega = "RECOGER" | "DOMICILIO";

export const METODO_PAGO_LABEL: Record<MetodoPago, string> = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
  TARJETA: "Tarjeta",
};

export interface PublicPuntoEnvio {
  id: string;
  nombre: string;
  direccion: string;
  pedidoMinimo: string | null;
}

export interface CreatePublicOrderPayload {
  clienteNombre: string;
  clienteTelefono: string;
  // Correo general del cliente — opcional, independiente de facturación
  // (distinto de facturaCorreo más abajo). Ver checkout-modal.tsx, paso
  // "datos".
  clienteCorreo?: string;
  notas?: string;
  horaRecogidaTipo?: HoraRecogidaTipo;
  horaRecogida?: string;
  // "YYYY-MM-DD" del día elegido; sin él, hoy.
  fechaEntrega?: string;
  metodoPago: MetodoPago;
  metodoEntrega?: MetodoEntrega;
  puntoEnvioId?: string;
  // Required (enforced in PublicService, not here) only when metodoEntrega =
  // DOMICILIO. direccionReferencias is always optional.
  direccionCalle?: string;
  direccionNumero?: string;
  direccionColonia?: string;
  direccionReferencias?: string;
  requiereFactura?: boolean;
  facturaRazonSocial?: string;
  facturaRfc?: string;
  facturaRegimenFiscal?: string;
  facturaUsoCfdi?: string;
  facturaCodigoPostal?: string;
  facturaCorreo?: string;
  items: { productId: string; cantidad: number; modifierOptionIds?: string[]; nota?: string }[];
}

export interface PublicOrderItem {
  id: string;
  productId: string | null;
  nombreProducto: string;
  precioUnitario: string;
  cantidad: number;
  // Nota por producto (solo B2C); null cuando la línea no la trae.
  nota?: string | null;
  // Extras de la línea (precioAdicional por unidad, string decimal); ausente si el endpoint no los incluye.
  modificadores?: { nombreGrupo: string; nombre: string; precioAdicional: string }[];
}

export type EstadoPedido = "PENDIENTE_CONFIRMACION" | "CONFIRMADO_SURTIENDO" | "LISTO_ENTREGA" | "DESPACHADO";
export type EstadoPago = "PENDIENTE" | "PROCESANDO" | "PAGADO" | "FALLIDO" | "REEMBOLSADO";

export interface PublicOrder {
  id: string;
  folio: string;
  clienteNombre: string;
  clienteTelefono: string;
  clienteCorreo: string | null;
  notas: string | null;
  horaRecogidaTipo: HoraRecogidaTipo;
  horaRecogida: string | null;
  fechaEntrega?: string | null;
  metodoPago: MetodoPago;
  // Only meaningful for TARJETA — EFECTIVO/TRANSFERENCIA are always PAGADO.
  estadoPago: EstadoPago;
  // Present only for metodoPago = TARJETA, right after creating the order —
  // needed to confirm the payment client-side with Stripe.js. Absent (not
  // just undefined-in-practice, actually never sent) for any other method.
  clientSecret?: string | null;
  // Set only once estadoPago = REEMBOLSADO — see OrdersService.reembolsar.
  stripeRefundId?: string | null;
  metodoEntrega: MetodoEntrega;
  puntoEnvioId: string | null;
  direccionCalle: string | null;
  direccionNumero: string | null;
  direccionColonia: string | null;
  direccionReferencias: string | null;
  requiereFactura: boolean;
  facturaRazonSocial: string | null;
  facturaRfc: string | null;
  facturaRegimenFiscal: string | null;
  facturaUsoCfdi: string | null;
  facturaCodigoPostal: string | null;
  facturaCorreo: string | null;
  estadoPedido: EstadoPedido;
  descuentoTotal: string;
  notasDescuento: string | null;
  total: string;
  items: PublicOrderItem[];
}

export interface Order extends PublicOrder {
  tenantId: string;
  canalOrigen: string;
  createdAt: string;
  updatedAt: string;
}

// Agrupación de EstadoPago que usa el negocio (espejo de backend/src/common/estado-pago.ts):
// NO_COMPLETADO = PENDIENTE + PROCESANDO + FALLIDO (un intento de pago, no un pedido).
export type GrupoEstadoPago = "PAGADO" | "NO_COMPLETADO" | "REEMBOLSADO";

export interface OrdersFilter {
  estadoPedido?: EstadoPedido;
  // Panel activo: solo pagados + reembolsados. Sin esto el backend devuelve todo, como siempre.
  soloPagados?: boolean;
  desde?: string;
  hasta?: string;
}

// Comparador de importe — mismo shape que acepta el backend en los 3
// endpoints que lo soportan (Order.total, PedidoB2b.total, Payment.amount;
// ver backend/src/common/filtro-importe.ts). `valor` es obligatorio si
// `operador` viene presente; `valorHasta` solo si `operador === "ENTRE"` —
// el backend vuelve a validar esto, esto es solo el tipo del lado cliente.
export type FiltroImporteOperador = "MAYOR_IGUAL" | "MENOR_IGUAL" | "IGUAL" | "ENTRE";

export interface FiltroImporte {
  operador?: FiltroImporteOperador;
  valor?: number;
  valorHasta?: number;
}

function appendFiltroImporte(params: URLSearchParams, filter?: FiltroImporte) {
  if (filter?.operador) params.set("operador", filter.operador);
  if (filter?.valor !== undefined) params.set("valor", String(filter.valor));
  if (filter?.valorHasta !== undefined) params.set("valorHasta", String(filter.valorHasta));
}

export interface HistoricoOrdersFilter extends FiltroImporte {
  estadoPedido?: EstadoPedido;
  metodoPago?: MetodoPago;
  estadoPago?: GrupoEstadoPago;
  desde?: string;
  hasta?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedOrders {
  data: Order[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Payment {
  id: string;
  amount: string;
  currency: string;
  status: EstadoPago;
  paymentMethodType: string | null;
  cardBrand: string | null;
  last4: string | null;
  capturedAt: string | null;
  createdAt: string;
  folio: string;
}

export interface PaymentsFilter extends FiltroImporte {
  status?: EstadoPago;
  paymentMethodType?: string;
  desde?: string;
  hasta?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedPayments {
  data: Payment[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface OrderSummary {
  pedidosHoy: number;
  ingresosHoy: string;
  ticketPromedioHoy: string;
  promocionesActivas: number;
}

export interface OrdersPorDia {
  fecha: string;
  pedidos: number;
}

export type FacturacionModo = "OBLIGATORIO" | "OPCIONAL" | "DESACTIVADO";

// Rango semanal recurrente en el que el storefront de mayoreo (/mayoreo/[slug])
// acepta pedidos nuevos — ver Tenant.pedidoB2bVentana* / ventanaRecepcionB2b
// en UpdateTenantSettingsPayload. null en TenantSettings significa "sin
// ventana configurada" (el storefront acepta pedidos en cualquier momento).
export interface VentanaRecepcionB2b {
  aperturaDia: DiaSemanaPedidoB2b;
  aperturaHora: string;
  cierreDia: DiaSemanaPedidoB2b;
  cierreHora: string;
}

export interface TenantSettings {
  nombre: string;
  estadoTienda: EstadoTienda;
  publicadaAt: string | null;
  cuenta: CuentaNegocio;
  // null para tenants creados antes de este campo — se actualiza
  // manualmente desde Ajustes.
  giroNegocio: GiroNegocio | null;
  mensajeBienvenida: string;
  horarioAtencion: HorarioSemana | null;
  ubicacion: string | null;
  botApiKey: string;
  // Sentido inverso a botApiKey (Aelika -> Botpress, no Botpress -> Aelika)
  // — ver comentario en schema.prisma. null hasta que se configure.
  botWebhookUrl: string | null;
  botWebhookSecret: string | null;
  // Umbral del candado de frecuencia (días entre envíos MARKETING al mismo
  // Cliente) — null = usa el default del backend (7 días).
  candadoMarketingDias: number | null;
  anticipacionPickupMinutos: number;
  anticipacionDomicilioMinutos: number;
  diasMaxAgendarPickup: number;
  diasMaxAgendarDomicilio: number;
  facturacionModo: FacturacionModo;
  // Menudeo: el negocio acepta pago en efectivo. Solo se apaga con cobros con tarjeta activos.
  aceptaTarjeta?: boolean;
  aceptaEfectivo?: boolean;
  stripeContactEmail: string | null;
  // Read-only — never sent via UpdateTenantSettingsPayload. Managed through
  // createTenantStripeAccount/fetchTenantStripeStatus instead.
  stripeAccountId: string | null;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  ventanaRecepcionB2b: VentanaRecepcionB2b | null;
  // Modalidades de cobro B2B activas (Ajustes → Pagos). Siempre al menos una.
  modalidadesCobroB2b: ModalidadPagoB2b[];
  // Mínimo de piezas por pedido de mayoreo; 0 = sin mínimo.
  pedidoB2bMinimoPiezas: number;
  // Calendario del portal del cliente B2B (hora de Ciudad de México).
  portalHoraEntrega: string;
  portalHorasAgregarDia: number;
  portalHorasModificar: number;
  portalHorizonteSemanas: number;
  // 10 dígitos, o null = sin número (el portal oculta «Contactar al negocio»).
  numeroAtencion: string | null;
}

export interface TenantStripeStatus {
  estado: "sin_cuenta" | "con_cuenta";
  stripeAccountId?: string;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  /** false = este entorno no tiene Stripe configurado. */
  configurado?: boolean;
}

export interface UpdateTenantSettingsPayload {
  giroNegocio?: GiroNegocio;
  mensajeBienvenida?: string;
  horarioAtencion?: HorarioSemana;
  ubicacion?: string;
  facturacionModo?: FacturacionModo;
  aceptaTarjeta?: boolean;
  aceptaEfectivo?: boolean;
  anticipacionPickupMinutos?: number;
  anticipacionDomicilioMinutos?: number;
  diasMaxAgendarPickup?: number;
  diasMaxAgendarDomicilio?: number;
  stripeContactEmail?: string;
  // Objeto para configurar, null para limpiar (vuelve a "sin ventana
  // configurada"), omitido para no tocarla — mismo contrato que
  // UpdateTenantDto.ventanaRecepcionB2b en el backend.
  ventanaRecepcionB2b?: VentanaRecepcionB2b | null;
  // Modalidades de cobro B2B activas: al menos una, sin repetidas (solo negocios de mayoreo).
  modalidadesCobroB2b?: ModalidadPagoB2b[];
  // Entero ≥ 0 (0 = sin mínimo).
  pedidoB2bMinimoPiezas?: number;
  // Calendario del portal: HH:mm; horas enteras 0–168; semanas 0–4; número de 10 dígitos (null o "" lo quita).
  portalHoraEntrega?: string;
  portalHorasAgregarDia?: number;
  portalHorasModificar?: number;
  portalHorizonteSemanas?: number;
  numeroAtencion?: string | null;
  botWebhookUrl?: string;
  botWebhookSecret?: string;
  candadoMarketingDias?: number;
}

export interface PuntoEnvio {
  id: string;
  tenantId: string;
  nombre: string;
  direccion: string;
  pedidoMinimo: string | null;
  activo: boolean;
}

export interface CreatePuntoEnvioPayload {
  nombre: string;
  direccion: string;
  pedidoMinimo?: number;
  activo?: boolean;
}

export interface UpdatePuntoEnvioPayload {
  nombre?: string;
  direccion?: string;
  pedidoMinimo?: number;
  activo?: boolean;
}

// --- Notificaciones (/dashboard/ajustes/notificaciones) ---

export type NotificacionCanalTipo = "TELEGRAM" | "CORREO" | "WHATSAPP";
export type NotificacionEvento =
  | "PEDIDO_RECIBIDO"
  | "PEDIDO_CONFIRMADO"
  | "PEDIDO_EN_CAMINO"
  | "PEDIDO_ENTREGADO"
  | "PAGO_CONFIRMADO"
  | "PEDIDO_MODIFICADO_CLIENTE"
  | "RESUMEN_SEMANAL"
  | "ENTREGA_CONFIRMADA";
export type NotificacionAudiencia = "CLIENTE" | "NEGOCIO";

// `config` shape depende de `tipo` — ver comentario en schema.prisma:
//   TELEGRAM -> { chatId: string } (lo captura el webhook de conexión)
//   CORREO   -> { nombreRemitente: string, correoDestino?: string }; en MAYOREO es { nombreRemitente: string, correos: string[] } (resumen semanal)
//   WHATSAPP -> { destinatarios: DestinatarioWhatsapp[] } (solo mayoreo; el backend normaliza los teléfonos)
export interface DestinatarioWhatsapp {
  id: string;
  nombre: string;
  telefono: string;
}

export interface NotificacionCanalConfig {
  id: string;
  tenantId: string;
  tipo: NotificacionCanalTipo;
  activo: boolean;
  conectado: boolean;
  config: Record<string, unknown>;
}

export interface NotificacionEventoConfig {
  id: string;
  tenantId: string;
  evento: NotificacionEvento;
  audiencia: NotificacionAudiencia;
  canalConfigId: string;
  activo: boolean;
  canalConfig: NotificacionCanalConfig;
}

export interface CreateNotificacionCanalConfigPayload {
  tipo: NotificacionCanalTipo;
  config: Record<string, unknown>;
  activo?: boolean;
}

export interface UpdateNotificacionCanalConfigPayload {
  config?: Record<string, unknown>;
  activo?: boolean;
}

export interface CreateNotificacionEventoConfigPayload {
  evento: NotificacionEvento;
  audiencia: NotificacionAudiencia;
  canalConfigId: string;
  activo?: boolean;
}

export interface UpdateNotificacionEventoConfigPayload {
  activo?: boolean;
  canalConfigId?: string;
}

// --- Códigos de descuento B2B (/dashboard/ajustes/codigos-descuento) ---
// usosActuales es derivado por el backend (conteo de PedidoB2b vinculados,
// incluyendo cancelados) en cada GET — nunca se manda al crear/editar, solo
// se muestra. usosMaximos/fechaLimite null = ilimitado/sin fecha límite.
export interface CodigoDescuentoB2b {
  id: string;
  tenantId: string;
  codigo: string;
  descuentoPorcentaje: string;
  activo: boolean;
  usosMaximos: number | null;
  fechaLimite: string | null;
  usosActuales: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCodigoDescuentoB2bPayload {
  codigo: string;
  descuentoPorcentaje: number;
  activo?: boolean;
  usosMaximos?: number | null;
  fechaLimite?: string | null;
}

export interface UpdateCodigoDescuentoB2bPayload {
  codigo?: string;
  descuentoPorcentaje?: number;
  activo?: boolean;
  usosMaximos?: number | null;
  fechaLimite?: string | null;
}

class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    // Código estructurado opcional (ej. Lealtad: PREMIO_PENDIENTE,
    // SELLO_YA_REGISTRADO_HOY, TOKEN_NO_ENCONTRADO) — presente solo cuando
    // el backend lo manda en el body del error. undefined en todo lo
    // demás, que sigue sin código y se distingue solo por `status`/
    // `message` como siempre. Ver lealtad-errors.ts en el backend.
    public code?: string,
    // Cuerpo completo del error, para los que traen datos (ej. CORREO_NO_VERIFICADO → registroId).
    public datos?: Record<string, unknown>,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit, { sinAvisoSesion = false } = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  const body = await res.json().catch(() => null);

  if (!res.ok) {
    // 401 con sesión enviada = el token ya no vale (usuario desactivado/borrado o token vencido): al login con aviso.
    // Un 401 sin sesión (ej. credenciales incorrectas en /auth/login) se queda como error normal del formulario.
    if (res.status === 401 && !sinAvisoSesion && new Headers(init?.headers).has("Authorization")) avisarSesionInvalida();
    // 403 con el código de tipo no soportado y sesión enviada (llamada del panel): el panel muestra «no habilitado». Cualquier otro
    // 403 u otro error no cambia nada; el error se lanza igual abajo, así que ninguna pantalla se queda cargando.
    if (res.status === 403 && body?.code === CODIGO_TIPO_NO_SOPORTADO && new Headers(init?.headers).has("Authorization")) {
      avisarTipoNoSoportado();
    }
    const message = body?.message ?? "Ocurrió un error inesperado";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status, body?.code, body ?? undefined);
  }

  return body as T;
}

function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export function checkSlugAvailability(slug: string) {
  return request<{ slug: string; available: boolean; motivo: "INVALIDO" | "RESERVADO" | "EN_USO" | null }>(
    `/auth/slug-availability?slug=${encodeURIComponent(slug)}`,
  );
}

/** Registro pendiente: la cuenta se crea al verificar el código que llega por correo. */
export interface RegistroPendiente {
  registroId: string;
  email: string;
  reenviarEnSegundos: number;
}

export function register(payload: RegisterPayload) {
  return request<RegistroPendiente>("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function verificarCorreo(payload: { registroId: string; codigo: string }) {
  return request<SesionAlta>("/auth/verificar-correo", { method: "POST", body: JSON.stringify(payload) });
}

export function reenviarCodigoVerificacion(registroId: string) {
  return request<{ reenviarEnSegundos: number }>("/auth/reenviar-codigo", { method: "POST", body: JSON.stringify({ registroId }) });
}

/** Paso 3 del alta. Los 401 aquí no son de la sesión del panel. */
export function fetchAlta(token: string) {
  return request<{ paso: number; nombreDueno: string; email: string }>("/auth/alta", { headers: authHeaders(token) }, { sinAvisoSesion: true });
}

export function crearNegocioAlta(token: string, payload: { nombreNegocio: string; slug: string; giroNegocio: GiroNegocio }) {
  return request<Session>(
    "/auth/alta/negocio",
    { method: "POST", headers: authHeaders(token), body: JSON.stringify(payload) },
    { sinAvisoSesion: true },
  );
}

export async function login(payload: LoginPayload) {
  const r = await request<(Session | SesionAlta) & { dispositivo?: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ ...payload, dispositivo: dispositivoDe(payload.email) }),
  });
  const { dispositivo, ...sesion } = r;
  if (dispositivo) guardarDispositivo(payload.email, dispositivo);
  return sesion as Session | SesionAlta;
}

export function fetchCurrentUser(token: string) {
  return request<CurrentUser>("/auth/me", { headers: authHeaders(token) });
}

export function fetchCategories(token: string) {
  return request<Category[]>("/categories", { headers: authHeaders(token) });
}

export function createCategory(token: string, payload: CreateCategoryPayload) {
  return request<Category>("/categories", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateCategory(token: string, id: string, payload: UpdateCategoryPayload) {
  return request<Category>(`/categories/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deleteCategory(token: string, id: string) {
  return request<void>(`/categories/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export function fetchProducts(token: string, categoryId?: string) {
  const query = categoryId ? `?categoryId=${encodeURIComponent(categoryId)}` : "";
  return request<Product[]>(`/products${query}`, { headers: authHeaders(token) });
}

export function fetchProduct(token: string, id: string) {
  return request<ProductDetail>(`/products/${id}`, { headers: authHeaders(token) });
}

export function createProduct(token: string, payload: CreateProductPayload) {
  return request<Product>("/products", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateProduct(token: string, id: string, payload: UpdateProductPayload) {
  return request<Product>(`/products/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deleteProduct(token: string, id: string) {
  return request<void>(`/products/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export function fetchUsers(token: string) {
  return request<TeamUser[]>("/users", { headers: authHeaders(token) });
}

export function createUser(token: string, payload: CreateUserPayload) {
  return request<TeamUser & { temporaryPassword: string }>("/users", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateUser(token: string, id: string, payload: UpdateUserPayload) {
  return request<TeamUser>(`/users/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function changePassword(token: string, payload: ChangePasswordPayload) {
  return request<{ success: boolean }>("/auth/change-password", {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function fetchPromotions(token: string) {
  return request<Promotion[]>("/promotions", { headers: authHeaders(token) });
}

export function createPromotion(token: string, payload: CreatePromotionPayload) {
  return request<Promotion>("/promotions", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updatePromotion(token: string, id: string, payload: UpdatePromotionPayload) {
  return request<Promotion>(`/promotions/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deletePromotion(token: string, id: string) {
  return request<void>(`/promotions/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export function fetchModifierGroups(token: string) {
  return request<ModifierGroup[]>("/modifier-groups", { headers: authHeaders(token) });
}

export function createModifierGroup(token: string, payload: CreateModifierGroupPayload) {
  return request<ModifierGroup>("/modifier-groups", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateModifierGroup(token: string, id: string, payload: UpdateModifierGroupPayload) {
  return request<ModifierGroup>(`/modifier-groups/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deleteModifierGroup(token: string, id: string) {
  return request<void>(`/modifier-groups/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export function createModifierOption(token: string, modifierGroupId: string, payload: CreateModifierOptionPayload) {
  return request<ModifierOption>(`/modifier-groups/${modifierGroupId}/opciones`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateModifierOption(token: string, optionId: string, payload: UpdateModifierOptionPayload) {
  return request<ModifierOption>(`/modifier-groups/opciones/${optionId}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deleteModifierOption(token: string, optionId: string) {
  return request<void>(`/modifier-groups/opciones/${optionId}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export function assignModifierGroupToProduct(token: string, modifierGroupId: string, productId: string, orden?: number) {
  return request<ProductModifierGroupAssignment>(`/modifier-groups/${modifierGroupId}/products/${productId}`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(orden !== undefined ? { orden } : {}),
  });
}

export function unassignModifierGroupFromProduct(token: string, modifierGroupId: string, productId: string) {
  return request<void>(`/modifier-groups/${modifierGroupId}/products/${productId}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

/** POST /tenant/me/publicar (solo Admin): idempotente; 409 FALTAN_PASOS si falta algo. */
export function publicarTienda(token: string) {
  return request<{ estadoTienda: EstadoTienda; publicadaAt: string | null; estadoCuenta: EstadoCuenta; pruebaTerminaAt: string | null }>("/tenant/me/publicar", {
    method: "POST",
    headers: authHeaders(token),
  });
}

export function fetchPublicTenant(slug: string) {
  return request<PublicTenantInfo>(`/public/tenants/${encodeURIComponent(slug)}`);
}

export function fetchPublicCatalog(slug: string) {
  return request<PublicCatalog>(`/public/tenants/${encodeURIComponent(slug)}/catalog`);
}

export function fetchPublicPuntosEnvio(slug: string) {
  return request<PublicPuntoEnvio[]>(`/public/tenants/${encodeURIComponent(slug)}/puntos-envio`);
}

export function createPublicOrder(slug: string, payload: CreatePublicOrderPayload) {
  return request<PublicOrder>(`/public/tenants/${encodeURIComponent(slug)}/orders`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Polling target while the checkout waits for Stripe's webhook to land — see
// TarjetaPagoForm in checkout-modal.tsx.
export function fetchPublicEstadoPago(slug: string, orderId: string) {
  return request<{ estadoPago: EstadoPago }>(
    `/public/tenants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/estado-pago`,
  );
}

export function fetchOrders(token: string, filter?: OrdersFilter) {
  const params = new URLSearchParams();
  if (filter?.estadoPedido) params.set("estadoPedido", filter.estadoPedido);
  if (filter?.soloPagados) params.set("soloPagados", "true");
  if (filter?.desde) params.set("desde", filter.desde);
  if (filter?.hasta) params.set("hasta", filter.hasta);
  const query = params.toString();
  return request<Order[]>(`/orders${query ? `?${query}` : ""}`, { headers: authHeaders(token) });
}

export function fetchOrdersHistorico(token: string, filter?: HistoricoOrdersFilter) {
  const params = new URLSearchParams();
  if (filter?.estadoPedido) params.set("estadoPedido", filter.estadoPedido);
  if (filter?.metodoPago) params.set("metodoPago", filter.metodoPago);
  if (filter?.estadoPago) params.set("estadoPago", filter.estadoPago);
  if (filter?.desde) params.set("desde", filter.desde);
  if (filter?.hasta) params.set("hasta", filter.hasta);
  if (filter?.page) params.set("page", String(filter.page));
  if (filter?.limit) params.set("limit", String(filter.limit));
  appendFiltroImporte(params, filter);
  const query = params.toString();
  return request<PaginatedOrders>(`/orders/historico${query ? `?${query}` : ""}`, { headers: authHeaders(token) });
}

export function fetchPayments(token: string, filter?: PaymentsFilter) {
  const params = new URLSearchParams();
  if (filter?.status) params.set("status", filter.status);
  if (filter?.paymentMethodType) params.set("paymentMethodType", filter.paymentMethodType);
  if (filter?.desde) params.set("desde", filter.desde);
  if (filter?.hasta) params.set("hasta", filter.hasta);
  if (filter?.page) params.set("page", String(filter.page));
  if (filter?.limit) params.set("limit", String(filter.limit));
  appendFiltroImporte(params, filter);
  const query = params.toString();
  return request<PaginatedPayments>(`/payments${query ? `?${query}` : ""}`, { headers: authHeaders(token) });
}

// Bypasses request() on purpose — same reason as exportOrdersHistoricoCsv:
// that wrapper always calls res.json(), but this endpoint returns a CSV
// file, not JSON.
export async function exportPaymentsCsv(
  token: string,
  filter?: Omit<PaymentsFilter, "page" | "limit">,
): Promise<Blob> {
  const params = new URLSearchParams();
  if (filter?.status) params.set("status", filter.status);
  if (filter?.paymentMethodType) params.set("paymentMethodType", filter.paymentMethodType);
  if (filter?.desde) params.set("desde", filter.desde);
  if (filter?.hasta) params.set("hasta", filter.hasta);
  const query = params.toString();

  const res = await fetch(`${API_URL}/payments/export${query ? `?${query}` : ""}`, {
    headers: authHeaders(token),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "No se pudo exportar los pagos";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
  }

  return res.blob();
}

// Bypasses request() on purpose — that wrapper always calls res.json(), but
// this endpoint returns a CSV file, not JSON. Reuses API_URL/authHeaders
// directly instead.
export async function exportOrdersHistoricoCsv(
  token: string,
  filter?: Omit<HistoricoOrdersFilter, "page" | "limit">,
): Promise<Blob> {
  const params = new URLSearchParams();
  if (filter?.estadoPedido) params.set("estadoPedido", filter.estadoPedido);
  if (filter?.metodoPago) params.set("metodoPago", filter.metodoPago);
  if (filter?.estadoPago) params.set("estadoPago", filter.estadoPago);
  if (filter?.desde) params.set("desde", filter.desde);
  if (filter?.hasta) params.set("hasta", filter.hasta);
  const query = params.toString();

  const res = await fetch(`${API_URL}/orders/historico/export${query ? `?${query}` : ""}`, {
    headers: authHeaders(token),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "No se pudo exportar el histórico";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
  }

  return res.blob();
}

export function fetchOrdersSummary(token: string, range: { desde: string; hasta: string }) {
  const params = new URLSearchParams({ desde: range.desde, hasta: range.hasta });
  return request<OrderSummary>(`/orders/summary?${params.toString()}`, { headers: authHeaders(token) });
}

export function fetchOrdersSummaryDaily(token: string, range: { desde: string; hasta: string }) {
  const params = new URLSearchParams({ desde: range.desde, hasta: range.hasta });
  return request<OrdersPorDia[]>(`/orders/summary/daily?${params.toString()}`, { headers: authHeaders(token) });
}

export interface OrdersPorEstatus {
  estadoPedido: EstadoPedido;
  conteo: number;
}

export function fetchOrdersSummaryPorEstatus(token: string, range: { desde: string; hasta: string }) {
  const params = new URLSearchParams({ desde: range.desde, hasta: range.hasta });
  return request<OrdersPorEstatus[]>(`/orders/summary/estatus?${params.toString()}`, { headers: authHeaders(token) });
}

export function fetchOrder(token: string, id: string) {
  return request<Order>(`/orders/${id}`, { headers: authHeaders(token) });
}

export function avanzarOrder(token: string, id: string) {
  return request<Order>(`/orders/${id}/avanzar`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}

export function reembolsarOrder(token: string, id: string) {
  return request<Order>(`/orders/${id}/reembolsar`, {
    method: "POST",
    headers: authHeaders(token),
  });
}

export function fetchTenantSettings(token: string) {
  return request<TenantSettings>("/tenant/me", { headers: authHeaders(token) });
}

/** Lo que ven y editan Admin y Gerente en Ajustes → Información del negocio (recurso aparte de /tenant/me, solo Admin). */
export interface NegocioSettings {
  // Solo viene para el Admin; el backend lo omite para el Gerente.
  giroNegocio?: GiroNegocio | null;
  mensajeBienvenida: string;
  horarioAtencion: HorarioSemana | null;
  ubicacion: string | null;
}

export type UpdateNegocioPayload = Partial<{
  giroNegocio: GiroNegocio;
  mensajeBienvenida: string;
  horarioAtencion: HorarioSemana;
  ubicacion: string;
}>;

export function fetchNegocio(token: string) {
  return request<NegocioSettings>("/tenant/negocio", { headers: authHeaders(token) });
}

export function updateNegocio(token: string, payload: UpdateNegocioPayload) {
  return request<NegocioSettings>("/tenant/negocio", {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateTenantSettings(token: string, payload: UpdateTenantSettingsPayload) {
  return request<TenantSettings>("/tenant/me", {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

/** Cuántos clientes B2B activos (sin baja) usan cada modalidad: se muestra antes de confirmar que se desactiva una. */
export function fetchUsoModalidadesCobro(token: string) {
  return request<Record<ModalidadPagoB2b, number>>("/tenant/me/modalidades-cobro/uso", { headers: authHeaders(token) });
}

export function regenerateBotApiKey(token: string) {
  return request<TenantSettings>("/tenant/me/regenerate-bot-key", {
    method: "POST",
    headers: authHeaders(token),
  });
}

/** `destino` decide a qué pantalla regresa Stripe: el paso 6 del alta o Ajustes → Pagos. */
export function createTenantStripeAccount(token: string, destino: "alta" | "ajustes" = "ajustes") {
  return request<{ url: string }>("/tenant/me/stripe-account", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ destino }),
  });
}

export function fetchTenantStripeStatus(token: string) {
  return request<TenantStripeStatus>("/tenant/me/stripe-status", { headers: authHeaders(token) });
}

export function fetchPuntosEnvio(token: string) {
  return request<PuntoEnvio[]>("/puntos-envio", { headers: authHeaders(token) });
}

export function createPuntoEnvio(token: string, payload: CreatePuntoEnvioPayload) {
  return request<PuntoEnvio>("/puntos-envio", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updatePuntoEnvio(token: string, id: string, payload: UpdatePuntoEnvioPayload) {
  return request<PuntoEnvio>(`/puntos-envio/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deletePuntoEnvio(token: string, id: string) {
  return request<void>(`/puntos-envio/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

// ---- Días sin entrega (festivos) de mayoreo. Fechas "YYYY-MM-DD" (calendario del negocio, sin hora). ----

export interface DiaSinEntrega {
  id: string;
  fecha: string;
  nota: string | null;
}

export interface EntregaAfectadaPorDiaSinEntrega {
  folio: string;
  cliente: string;
  estadoPedido: string;
  pagado: boolean;
}

export interface MarcarDiaSinEntregaResultado {
  dia: DiaSinEntrega;
  /** Entregas vigentes ya programadas ese día: no se tocan, el equipo las resuelve con cada cliente. */
  afectadas: { total: number; entregas: EntregaAfectadaPorDiaSinEntrega[] };
}

export function fetchDiasSinEntrega(token: string) {
  return request<DiaSinEntrega[]>("/dias-sin-entrega", { headers: authHeaders(token) });
}

export function marcarDiaSinEntrega(token: string, payload: { fecha: string; nota?: string }) {
  return request<MarcarDiaSinEntregaResultado>("/dias-sin-entrega", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function quitarDiaSinEntrega(token: string, id: string) {
  return request<void>(`/dias-sin-entrega/${id}`, { method: "DELETE", headers: authHeaders(token) });
}

export function fetchNotificacionCanales(token: string) {
  return request<NotificacionCanalConfig[]>("/notificaciones/canales", { headers: authHeaders(token) });
}

export function createNotificacionCanal(token: string, payload: CreateNotificacionCanalConfigPayload) {
  return request<NotificacionCanalConfig>("/notificaciones/canales", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateNotificacionCanal(token: string, id: string, payload: UpdateNotificacionCanalConfigPayload) {
  return request<NotificacionCanalConfig>(`/notificaciones/canales/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deleteNotificacionCanal(token: string, id: string) {
  return request<void>(`/notificaciones/canales/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export function fetchNotificacionEventos(token: string) {
  return request<NotificacionEventoConfig[]>("/notificaciones/eventos", { headers: authHeaders(token) });
}

export function createNotificacionEvento(token: string, payload: CreateNotificacionEventoConfigPayload) {
  return request<NotificacionEventoConfig>("/notificaciones/eventos", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateNotificacionEvento(token: string, id: string, payload: UpdateNotificacionEventoConfigPayload) {
  return request<NotificacionEventoConfig>(`/notificaciones/eventos/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deleteNotificacionEvento(token: string, id: string) {
  return request<void>(`/notificaciones/eventos/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export interface ResumenPruebaResultado {
  resultado: "EXITO" | "FALLO";
  motivo: string | null;
  destinatarios: number;
  conPedidos: boolean;
  semanaInicio: string;
  semanaFin: string;
}

/** «Enviar resumen de prueba» (solo Dueño, mayoreo): manda ahora el resumen de la semana elegida (por defecto la anterior) a la lista del canal Correo. */
export function enviarResumenSemanalPrueba(token: string, semanaInicio?: string) {
  return request<ResumenPruebaResultado>("/notificaciones/resumen-semanal/prueba", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(semanaInicio ? { semanaInicio } : {}),
  });
}

export interface ResumenClientePruebaResultado {
  resultado: "EXITO" | "FALLO";
  motivo: string | null;
  semanaInicio: string;
  semanaFin: string;
}

/** «Resumen semanal para clientes»: correo de respuestas (Reply-To) del negocio. */
export function fetchResumenClientesConfig(token: string) {
  // `clientesConEnvio`: clientes B2B sin baja con el envío encendido y correo capturado (contador de la tarjeta).
  return request<{ correoRespuestas: string | null; clientesConEnvio?: number }>("/notificaciones/resumen-semanal/clientes/config", {
    headers: authHeaders(token),
  });
}

export function guardarResumenClientesConfig(token: string, correoRespuestas: string | null) {
  return request<{ correoRespuestas: string | null }>("/notificaciones/resumen-semanal/clientes/config", {
    method: "PUT",
    headers: authHeaders(token),
    body: JSON.stringify({ correoRespuestas }),
  });
}

/** Prueba del resumen de UN cliente: mismo correo y Excel que recibiría, enviados a la dirección escrita (no al cliente). */
export function enviarResumenClientePrueba(token: string, payload: { clienteId: string; correo: string; semanaInicio?: string }) {
  return request<ResumenClientePruebaResultado>("/notificaciones/resumen-semanal/clientes/prueba", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export interface EntregaConfirmadaPruebaResultado {
  resultado: "EXITO" | "FALLO";
  motivo: string | null;
  /** Fecha (AAAA-MM-DD) de la entrega que se usó para armar la prueba. */
  fechaEntrega: string;
}

/** Prueba de «Entrega confirmada» con UN cliente: el correo que recibiría (con su entrega entregada más reciente), enviado a la dirección escrita (no al cliente). */
export function enviarEntregaConfirmadaPrueba(token: string, payload: { clienteId: string; correo: string }) {
  return request<EntregaConfirmadaPruebaResultado>("/notificaciones/entrega-confirmada/prueba", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function conectarTelegram(token: string) {
  return request<{ url: string; venceEnSegundos: number }>("/notificaciones/telegram/conectar", {
    method: "POST",
    headers: authHeaders(token),
  });
}

export function fetchCodigosDescuentoB2b(token: string) {
  return request<CodigoDescuentoB2b[]>("/codigos-descuento-b2b", { headers: authHeaders(token) });
}

export function createCodigoDescuentoB2b(token: string, payload: CreateCodigoDescuentoB2bPayload) {
  return request<CodigoDescuentoB2b>("/codigos-descuento-b2b", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateCodigoDescuentoB2b(token: string, id: string, payload: UpdateCodigoDescuentoB2bPayload) {
  return request<CodigoDescuentoB2b>(`/codigos-descuento-b2b/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function deleteCodigoDescuentoB2b(token: string, id: string) {
  return request<void>(`/codigos-descuento-b2b/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

// --- Motor de reglas de notificación (/dashboard/notificaciones/{recontacto,seguimiento}, Módulo 3) ---

export type ReglaTriggerTipo =
  | "EVENTO_PEDIDO"
  | "ESTADO_CLIENTE"
  | "FECHA_PROGRAMADA"
  | "MANUAL"
  | "RESERVA_AUTOMATICA"
  | "RECORDATORIO_SEMANAL_PEDIDO";
export type ReglaCanal = "WHATSAPP";
export type ReglaMensajeCategoria = "UTILITY" | "MARKETING";
export type ReglaFiltroCampo = "TOTAL_PEDIDOS" | "ULTIMO_PEDIDO_ANTIGUEDAD_DIAS" | "PRIMER_PEDIDO_ANTIGUEDAD_DIAS";
// IGUAL solo tiene sentido para TOTAL_PEDIDOS — el backend lo rechaza para
// los dos campos de antigüedad (ver ReglasService.validarFiltro).
export type ReglaFiltroOperador = "MAYOR_IGUAL" | "MENOR_IGUAL" | "IGUAL";
export type ReglaPlantillaVariableFuente = "CAMPO_CLIENTE" | "VALOR_FIJO" | "CAMPO_PEDIDO" | "NOMBRE_NEGOCIO" | "CAMPO_RESERVA" | "SEMANA_SIGUIENTE";
export type ReglaTriggerOrigenPedido = "ORDER" | "PEDIDO_B2B";

export interface FiltroCondicion {
  campo: ReglaFiltroCampo;
  operador: ReglaFiltroOperador;
  valor: number;
}

// Filtro del trigger RESERVA_AUTOMATICA (solo hoteles): condiciones sobre la reserva, unidas con Y. Días de calendario en
// CDMX; "días para el check-in" es negativo si ya pasó (0 = hoy); "días desde el check-out" 0 = hoy, 1 = ayer.
export type ReservaFiltroCampo = "DIAS_PARA_CHECKIN" | "DIAS_DESDE_CHECKOUT" | "IDIOMA_HUESPED";
export interface CondicionReserva {
  campo: ReservaFiltroCampo;
  operador: "IGUAL" | "MAYOR_IGUAL" | "MENOR_IGUAL" | "ES" | "NO_ES";
  valor: number | string;
}
// triggerConfig de RESERVA_AUTOMATICA: cada hora, o diaria desde `hora` (0-23, CDMX) hasta el fin del día.
export interface ReservaTriggerConfig {
  frecuencia: "CADA_HORA" | "DIARIA";
  hora?: number;
}

export interface PlantillaVariable {
  posicion: number;
  fuente: ReglaPlantillaVariableFuente;
  valor: string;
}

// Catálogo de variables de plantilla (GET /reglas/catalogo-variables) —
// fuente única compartida por el dropdown del panel, la validación del
// backend al guardar y la resolución al enviar (ver
// backend/src/notificaciones-reglas/plantilla-variable-catalogo.ts).
// Agregar una variable nueva al catálogo es agregar una entrada ahí — este
// archivo no necesita ningún cambio para que aparezca en el dropdown.
export type CatalogoVariableGrupo = "CLIENTE" | "PEDIDO" | "NEGOCIO" | "RESERVA" | "SEMANA";

export type CatalogoVariableRestriccion =
  | { tipo: "ninguna" }
  | { tipo: "evento_pedido"; motivo: string }
  | { tipo: "evento_pedido_menudeo"; motivo: string }
  | { tipo: "reserva"; motivo: string }
  | { tipo: "semana"; motivo: string };

export interface CatalogoVariableDef {
  fuente: ReglaPlantillaVariableFuente;
  valor: string;
  grupo: CatalogoVariableGrupo;
  label: string;
  ejemplo: string;
  restriccion: CatalogoVariableRestriccion;
  fallback: string;
}

// Shape de Regla.triggerConfig cuando trigger = EVENTO_PEDIDO — ver
// backend/prisma/schema.prisma. `estatus` es un valor de EstadoPedido (si
// origen = ORDER) o PedidoB2bEstado (si origen = PEDIDO_B2B) — dos enums
// con distinto número de valores, ver ESTATUS_POR_ORIGEN abajo.
export interface EventoPedidoTriggerConfig {
  origen: ReglaTriggerOrigenPedido;
  estatus: string;
}

// Shape cuando trigger = FECHA_PROGRAMADA — instante absoluto en ISO 8601
// con offset (ej. terminado en "Z"), una hora en punto (minutos/segundos en
// cero, el job periódico corre cada hora — ver ReglasService.validarTriggerConfig,
// que lo rechaza si no).
export interface FechaProgramadaTriggerConfig {
  fechaHora: string;
}

// triggerConfig de RECORDATORIO_SEMANAL_PEDIDO (solo mayoreo): se evalúa ese día de la semana desde `hora` (0-23, CDMX)
// hasta el fin del mismo día.
export type DiaSemanaRegla = "lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo";
export interface RecordatorioSemanalTriggerConfig {
  diaSemana: DiaSemanaRegla;
  hora: number;
}

export interface Regla {
  id: string;
  tenantId: string;
  nombre: string;
  trigger: ReglaTriggerTipo;
  // null para ESTADO_CLIENTE/MANUAL — ver el shape específico arriba para
  // EVENTO_PEDIDO/FECHA_PROGRAMADA.
  triggerConfig: Record<string, unknown> | null;
  // Siempre [] si trigger = EVENTO_PEDIDO (el Filtro no aplica — decisión
  // de producto ya tomada, el backend lo fuerza al guardar).
  filtro: FiltroCondicion[] | CondicionReserva[];
  canal: ReglaCanal;
  plantillaNombre: string;
  plantillaIdioma: string;
  plantillaCategoria: ReglaMensajeCategoria;
  // Solo para la vista previa en este panel — nunca se manda a Botpress.
  plantillaTexto: string | null;
  plantillaVariables: PlantillaVariable[];
  // Parte dinámica del botón de URL de la plantilla (el dominio va fijo en la plantilla de Meta); null = sin botón.
  botonUrlValor: string | null;
  activa: boolean;
  // Solo aplica a FECHA_PROGRAMADA — null hasta que el job la dispara.
  disparadaEn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateReglaPayload {
  nombre: string;
  trigger: ReglaTriggerTipo;
  triggerConfig?: Record<string, unknown>;
  filtro?: FiltroCondicion[] | CondicionReserva[];
  canal?: ReglaCanal;
  plantillaNombre: string;
  plantillaIdioma: string;
  plantillaCategoria: ReglaMensajeCategoria;
  plantillaTexto?: string;
  plantillaVariables?: PlantillaVariable[];
  // null o vacío quita el botón; sin enviar la clave no se toca.
  botonUrlValor?: string | null;
  activa?: boolean;
}

export type UpdateReglaPayload = Partial<CreateReglaPayload>;

export interface ResumenDisparoManual {
  clientesMatcheados: number;
  enviosDisparados: number;
  bloqueadosPorCandado: number;
  conError: number;
}

export function fetchReglas(token: string) {
  return request<Regla[]>("/reglas", { headers: authHeaders(token) });
}

export function fetchCatalogoVariables(token: string) {
  return request<CatalogoVariableDef[]>("/reglas/catalogo-variables", { headers: authHeaders(token) });
}

export function fetchRegla(token: string, id: string) {
  return request<Regla>(`/reglas/${id}`, { headers: authHeaders(token) });
}

export function createRegla(token: string, payload: CreateReglaPayload) {
  return request<Regla>("/reglas", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateRegla(token: string, id: string, payload: UpdateReglaPayload) {
  return request<Regla>(`/reglas/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function dispararReglaManual(token: string, id: string) {
  return request<ResumenDisparoManual>(`/reglas/${id}/disparar`, {
    method: "POST",
    headers: authHeaders(token),
  });
}

export interface ResumenEjecucionReserva {
  reservasEvaluadas: number;
  enviadas: number;
  omitidasYaEnviadas: number;
  fallidas: number;
  bloqueadasPorCandado: number;
  fueraDeVentana: boolean;
}

export function ejecutarReglaReservaAhora(token: string, id: string) {
  return request<ResumenEjecucionReserva>(`/reglas/${id}/ejecutar-ahora`, {
    method: "POST",
    headers: authHeaders(token),
  });
}

// «Ejecutar ahora» de un recordatorio semanal de pedido (mayoreo): mismo endpoint, distinto resumen.
export interface ResumenEjecucionRecordatorio {
  semanaInicio: string;
  semanaFin: string;
  evaluadas: number;
  enviadas: number;
  yaEnviadasPorSemana: number;
  fallidas: number;
  omitidasPorPedido: number;
}

export function ejecutarReglaRecordatorioAhora(token: string, id: string) {
  return request<ResumenEjecucionRecordatorio>(`/reglas/${id}/ejecutar-ahora`, {
    method: "POST",
    headers: authHeaders(token),
  });
}

// --- Storefront público de pedidos B2B (/mayoreo/[slug]) ---
// Deliberadamente separado de los tipos Public*/PedidoB2b* de arriba, aunque
// el nombre "Dia" choque en concepto con DiaSemana (horario) — ese tipo es
// para Tenant.horarioAtencion (minúsculas), este es el enum de Prisma
// DiaSemana del pedido B2B (mayúsculas), así que se nombra distinto para no
// confundir ambos.

export type DiaSemanaPedidoB2b = "LUNES" | "MARTES" | "MIERCOLES" | "JUEVES" | "VIERNES" | "SABADO" | "DOMINGO";

export const DIAS_SEMANA_PEDIDO_B2B: { value: DiaSemanaPedidoB2b; label: string }[] = [
  { value: "LUNES", label: "Lunes" },
  { value: "MARTES", label: "Martes" },
  { value: "MIERCOLES", label: "Miércoles" },
  { value: "JUEVES", label: "Jueves" },
  { value: "VIERNES", label: "Viernes" },
  { value: "SABADO", label: "Sábado" },
  { value: "DOMINGO", label: "Domingo" },
];

export type PedidoB2bModoCobro = "AL_INICIO" | "AL_FINAL";
// B2B: Por confirmar / Confirmado / En proceso / Completado. "Cancelado" NO es un valor: lo da `cancelado` (igual que en B2C).
// El servidor devuelve siempre COMPLETADO; "DESPACHADO" solo se conserva en el tipo porque el enum de reglas de
// notificación (legado) todavía lo incluye.
export type PedidoB2bEstado = "PENDIENTE_CONFIRMACION" | "CONFIRMADO_SURTIENDO" | "EN_PROCESO" | "COMPLETADO" | "DESPACHADO";
export type PedidoB2bEstadoEntrega = "PENDIENTE" | "LISTA" | "ENTREGADA" | "NO_RECOGIDA" | "CANCELADA";
export type PedidoB2bEstadoPago = "PENDIENTE" | "PAGADO";

// Semana calendario (lunes-domingo) a la que aplicará el pedido en curso —
// calculada por el backend en timezone México (siempre la próxima semana
// completa, sin importar qué día de la ventana sea hoy). Fechas "YYYY-MM-DD"
// — ver lib/pedido-b2b-fechas.ts para formatearlas sin desfase de timezone.
export interface PedidoB2bSemanaDestino {
  inicio: string;
  fin: string;
}

export interface PublicPedidoB2bTenantInfo {
  nombre: string;
  logoUrl: string | null;
  pedidoB2bMinimoPiezas: number;
  // A diferencia de PublicTenantInfo.abierto (B2C, horario de atención),
  // este refleja la ventana de recepción de pedidos del módulo B2B — ver
  // Tenant.pedidoB2bVentana* / common/ventana-recepcion-b2b.ts en el backend.
  // El storefront lo usa para bloquear el catálogo/checkout completos
  // mientras la ventana está cerrada; el backend vuelve a revisarlo
  // server-side en createPedido.
  abierto: boolean;
  // Mismo texto que el 409 de createPedido cuando abierto es false —
  // null cuando abierto es true. Ver pantalla de "ventana cerrada" en page.tsx.
  ventanaCerradaMensaje: string | null;
  // Mismo Tenant.facturacionModo que ya usa /tienda — controla si el
  // checkbox "Quiero factura" del resumen se muestra/exige.
  facturacionModo: FacturacionModo;
  // false = módulo Códigos de descuento apagado: el storefront no muestra el campo de código.
  codigosDescuentoActivo: boolean;
  semanaDestino: PedidoB2bSemanaDestino;
}

export interface PedidoB2bItemDiaInput {
  dia: DiaSemanaPedidoB2b;
  cantidad: number;
}

export interface PedidoB2bItemInput {
  productId: string;
  distribucion: PedidoB2bItemDiaInput[];
}

export interface PublicPedidoB2bItem {
  id: string;
  productId: string | null;
  nombreProducto: string;
  precioUnitario: string;
  cantidadTotal: number;
  distribucion: { id: string; dia: DiaSemanaPedidoB2b; cantidad: number }[];
}

export interface PublicPedidoB2b {
  id: string;
  folio: string;
  negocioNombre: string;
  contactoNombre: string;
  contactoTelefono: string;
  contactoCorreo: string;
  semanaInicio: string;
  modoCobro: PedidoB2bModoCobro;
  estado: PedidoB2bEstado;
  estadoPago: PedidoB2bEstadoPago;
  totalPiezas: number;
  codigoDescuentoTexto: string | null;
  descuentoPorcentajeAplicado: string | null;
  subtotal: string;
  descuentoTotal: string;
  total: string;
  requiereFactura: boolean;
  facturaRazonSocial: string | null;
  facturaRfc: string | null;
  facturaRegimenFiscal: string | null;
  facturaUsoCfdi: string | null;
  facturaCodigoPostal: string | null;
  facturaCorreo: string | null;
  items: PublicPedidoB2bItem[];
}

export function fetchPublicPedidoB2bTenant(slug: string) {
  return request<PublicPedidoB2bTenantInfo>(`/public/pedidos-b2b/tenants/${encodeURIComponent(slug)}`);
}

// El catálogo y la creación de pedidos de mayoreo ya no son públicos (Fase 4): se hacen con sesión del portal
// (lib/portal-api.ts → GET /portal/catalogo, POST /portal/pedidos).

// --- Pedidos B2B — panel autenticado (/dashboard/pedidos-b2b) ---

// Forma reportable (listado/export) — ver PedidosB2bService.REPORTABLE_SELECT
// en el backend. No trae items/distribución, solo lo necesario para la
// tarjeta de la lista.
export interface PedidoB2bReportable {
  id: string;
  folio: string;
  negocioNombre: string;
  contactoNombre: string;
  semanaInicio: string;
  estado: PedidoB2bEstado;
  estadoPago: PedidoB2bEstadoPago;
  modoCobro: PedidoB2bModoCobro;
  cancelado: boolean;
  // Marca «Modificado por el cliente» (null = sin marca).
  modificadoPorClienteAt: string | null;
  totalPiezas: number;
  total: string;
  createdAt: string;
}

export interface PaginatedPedidosB2b {
  data: PedidoB2bReportable[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Detalle completo (GET /pedidos-b2b/:id) — mismos campos que PublicPedidoB2b
// más los que solo tienen sentido del lado autenticado (cancelado,
// minimoPiezasAplicado, etc.).
export interface PedidoB2bEntrega {
  id: string;
  fecha: string;
  dia: DiaSemanaPedidoB2b;
  estado: PedidoB2bEstadoEntrega;
  // Fecha y hora del cierre (solo Entregada / No recogida).
  cerradaAt: string | null;
  // Pendiente de un día anterior a hoy (hora de Ciudad de México): la calcula el servidor, no se cierra sola.
  atrasada: boolean;
}

export interface PedidoB2bDetalle extends PublicPedidoB2b {
  // Cliente (Cliente.id) dueño del pedido: lo usa «Ver cliente» en el panel.
  clienteId?: string;
  cancelado: boolean;
  canceladoAt: string | null;
  // Marca «Modificado por el cliente»: la enciende el portal y se apaga al reconfirmar o con «Marcar como revisado».
  modificadoPorClienteAt?: string | null;
  // Versión del pedido para el control de concurrencia al editar (se manda como `version`).
  updatedAt?: string;
  minimoPiezasAplicado: number;
  // Solo en las respuestas del panel (no en el storefront público).
  entregas?: PedidoB2bEntrega[];
  // Fecha y hora en que se marcó Pagado (también solo en la forma del panel). null si está Pendiente, o si se pagó antes de
  // que existiera este dato.
  pagadoAt?: string | null;
  // Solo en GET /pedidos-b2b/:id (panel lateral): nota libre del cliente y código actual del cliente (null en pedidos viejos).
  notaCliente?: string | null;
  clienteCodigo?: string | null;
}

export interface ListPedidosB2bFilter extends FiltroImporte {
  estado?: PedidoB2bEstado;
  // Multi-valor (Pedidos activos pide los 3 estados activos de una vez).
  estados?: PedidoB2bEstado[];
  // Históricos: solo pedidos Completados y Cancelados.
  soloHistorico?: boolean;
  // Solo pedidos de semanas ANTERIORES a esta fecha ("YYYY-MM-DD"): los activos que quedaron de semanas pasadas.
  semanaAntesDe?: string;
  cancelado?: boolean;
  desde?: string;
  hasta?: string;
  // Coincidencia parcial, case-insensitive (ver ListPedidosB2bQueryDto en el
  // backend) — usado por "Históricos", que pagina de verdad y por lo tanto
  // necesita resolver este filtro en el servidor (a diferencia de "Pedidos
  // activos", que trae todo sin paginar y filtra en el cliente).
  negocioNombre?: string;
  // Filtro de Históricos por estado de pago.
  estadoPago?: PedidoB2bEstadoPago | PedidoB2bEstadoPago[];
  conCancelados?: boolean;
  page?: number;
  limit?: number;
}

function appendEstadoPago(params: URLSearchParams, estadoPago?: PedidoB2bEstadoPago | PedidoB2bEstadoPago[]) {
  const valores = Array.isArray(estadoPago) ? estadoPago : estadoPago ? [estadoPago] : [];
  if (valores.length > 0) params.set("estadoPago", valores.join(","));
}

export function fetchPedidosB2b(token: string, filter?: ListPedidosB2bFilter) {
  const params = new URLSearchParams();
  if (filter?.estados && filter.estados.length > 0) params.set("estados", filter.estados.join(","));
  else if (filter?.estado) params.set("estado", filter.estado);
  if (filter?.soloHistorico) params.set("soloHistorico", "true");
  if (filter?.semanaAntesDe) params.set("semanaAntesDe", filter.semanaAntesDe);
  if (filter?.cancelado !== undefined) params.set("cancelado", String(filter.cancelado));
  if (filter?.desde) params.set("desde", filter.desde);
  if (filter?.hasta) params.set("hasta", filter.hasta);
  if (filter?.negocioNombre) params.set("negocioNombre", filter.negocioNombre);
  appendEstadoPago(params, filter?.estadoPago);
  if (filter?.conCancelados) params.set("conCancelados", "true");
  if (filter?.page) params.set("page", String(filter.page));
  if (filter?.limit) params.set("limit", String(filter.limit));
  appendFiltroImporte(params, filter);
  const query = params.toString();
  return request<PaginatedPedidosB2b>(`/pedidos-b2b${query ? `?${query}` : ""}`, { headers: authHeaders(token) });
}

export function fetchPedidoB2b(token: string, id: string) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${id}`, { headers: authHeaders(token) });
}

// Agregado para /dashboard (Inicio B2B) — ver PedidosB2bService.resumen en
// el backend. "Semana en curso" es la que ya se está surtiendo, distinta de
// "próxima semana" (la que calcularSemanaDestino calcula para pedidos
// entrando ahora mismo por la ventana de recepción del storefront).
export interface PedidoB2bEntregaResumen {
  folio: string;
  negocioNombre: string;
  cantidad: number;
}

export interface PedidoB2bPendienteResumen {
  id: string;
  folio: string;
  negocioNombre: string;
  diasPendiente: number;
}

export interface PedidoB2bRankingProducto {
  nombreProducto: string;
  cantidadTotal: number;
}

export interface PedidoB2bResumen {
  semanaEnCurso: {
    inicio: string;
    fin: string;
    pendientesConfirmacion: number;
    confirmadosSurtiendo: number;
    enProceso: number;
    totalPiezas: number;
    entregasHoy: PedidoB2bEntregaResumen[];
    entregasManana: PedidoB2bEntregaResumen[];
    pendientesMasAntiguos: PedidoB2bPendienteResumen[];
  };
  proximaSemana: {
    inicio: string;
    fin: string;
    totalPedidos: number;
    totalPiezas: number;
  };
  rankingProductos: PedidoB2bRankingProducto[];
}

export function fetchPedidosB2bResumen(token: string) {
  return request<PedidoB2bResumen>("/pedidos-b2b/resumen", { headers: authHeaders(token) });
}

// `version` (opcional): el updatedAt del pedido tal como se cargó. Si cambió (p. ej. el cliente lo modificó en el portal), 409.
export function updatePedidoB2bItems(token: string, id: string, items: PedidoB2bItemInput[], version?: string) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${id}/items`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify({ items, ...(version ? { version } : {}) }),
  });
}

// Apaga la marca «Modificado por el cliente» sin cambiar nada más. Abierto a los 3 roles.
export function marcarRevisadoPedidoB2b(token: string, id: string) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${id}/marcar-revisado`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}

// «Cambios desde la última revisión» (GET /pedidos-b2b/:id/cambios). Ver backend pedidos-b2b-cambios.ts.
export interface PedidoB2bLineaCambio {
  productId: string | null;
  nombreProducto: string;
  tipo: "NUEVO" | "CAMBIO" | "ELIMINADO";
  antes: number | null;
  despues: number | null;
}
export interface PedidoB2bEntregaCambio {
  tipo: "NUEVA" | "ELIMINADA" | "MOVIDA" | "MODIFICADA";
  // "YYYY-MM-DD". En una ELIMINADA, la fecha que tenía.
  fecha: string;
  fechaAnterior?: string;
  piezas: number;
  lineas: PedidoB2bLineaCambio[];
}
export interface PedidoB2bCambios {
  entregas: PedidoB2bEntregaCambio[];
  nota: "NUEVA" | "MODIFICADA" | "QUITADA" | null;
  total: { antes: string; despues: string } | null;
  soloPrecios: boolean;
  sinDiferencias: boolean;
}
export interface PedidoB2bCambiosRespuesta {
  // NINGUNO = sin marca o cancelado; SIN_DETALLE = marca anterior a la referencia.
  estado: "NINGUNO" | "SIN_DETALLE" | "SIN_DIFERENCIAS" | "CON_CAMBIOS";
  cambios: PedidoB2bCambios | null;
}

export function fetchCambiosPedidoB2b(token: string, id: string) {
  return request<PedidoB2bCambiosRespuesta>(`/pedidos-b2b/${id}/cambios`, { headers: authHeaders(token) });
}

export function avanzarPedidoB2b(token: string, id: string) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${id}/avanzar`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}

// Cierra UNA entrega (nunca en bloque). Abierto a los 3 roles. Solo pedidos Confirmados o En proceso.
export function cerrarEntregaPedidoB2b(token: string, pedidoId: string, entregaId: string, estado: "ENTREGADA" | "NO_RECOGIDA") {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${pedidoId}/entregas/${entregaId}/cerrar`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify({ estado }),
  });
}

export function marcarPagadoPedidoB2b(token: string, id: string) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${id}/marcar-pagado`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}

// Solo Gerente/Dueño. Regresa el pago a Pendiente y limpia la fecha; nunca mueve el estado del pedido.
export function desmarcarPagadoPedidoB2b(token: string, id: string) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${id}/desmarcar-pagado`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}

export interface CorregirEntregaPedidoB2bPayload {
  // Solo entre Entregada y No recogida; sin él se conserva el estado.
  estado?: "ENTREGADA" | "NO_RECOGIDA";
  // El conjunto COMPLETO de líneas que debe quedar en la entrega (nunca precios: salen del catálogo).
  items: { productId: string; cantidad: number }[];
}

// Corrección del admin (Gerente/Dueño) sobre una entrega YA cerrada, en cualquier estado del pedido.
export function corregirEntregaPedidoB2b(token: string, pedidoId: string, entregaId: string, payload: CorregirEntregaPedidoB2bPayload) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${pedidoId}/entregas/${entregaId}/corregir`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function cancelarPedidoB2b(token: string, id: string) {
  return request<PedidoB2bDetalle>(`/pedidos-b2b/${id}/cancelar`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}

export interface ExportPedidosB2bFilter {
  estado?: PedidoB2bEstado;
  // Multi-valor — solo lo usa "Pedidos activos" para exportar
  // "Pendiente + Confirmado" en una sola llamada (ver
  // ExportPedidosB2bQueryDto en el backend). Si ambos llegan, el backend
  // prioriza `estados`.
  estados?: PedidoB2bEstado[];
  // Cancelación es un flag ortogonal a `estado` (no lo cambia, ver
  // schema.prisma) — un pedido cancelado conserva el estado que tenía al
  // cancelarse, así que sin `cancelado` explícito también se colaría en un
  // export que solo filtra por estado.
  cancelado?: boolean;
  desde?: string;
  hasta?: string;
  negocioNombre?: string;
  // Uno o varios (se envían separados por coma; un solo valor viaja igual que siempre). Vacío = sin filtrar.
  estadoPago?: PedidoB2bEstadoPago | PedidoB2bEstadoPago[];
  // Con `estados`: incluye además los pedidos cancelados en cualquier estado (selección «Cancelado» de Históricos).
  conCancelados?: boolean;
  soloHistorico?: boolean;
  // Solo cambia las columnas del Excel: Históricos manda HISTORICOS; sin ella salen las de Pedidos activos.
  vista?: "ACTIVOS" | "HISTORICOS";
}

// Bypasses request() on purpose: este endpoint regresa un archivo Excel (.xlsx), no JSON. El CSV del backend
// (GET /pedidos-b2b/export) ya no lo usa el panel.
export async function exportPedidosB2bXlsx(token: string, filter?: ExportPedidosB2bFilter): Promise<Blob> {
  const params = new URLSearchParams();
  if (filter?.estados && filter.estados.length > 0) params.set("estados", filter.estados.join(","));
  else if (filter?.estado) params.set("estado", filter.estado);
  if (filter?.cancelado !== undefined) params.set("cancelado", String(filter.cancelado));
  if (filter?.desde) params.set("desde", filter.desde);
  if (filter?.hasta) params.set("hasta", filter.hasta);
  if (filter?.negocioNombre) params.set("negocioNombre", filter.negocioNombre);
  appendEstadoPago(params, filter?.estadoPago);
  if (filter?.conCancelados) params.set("conCancelados", "true");
  if (filter?.soloHistorico) params.set("soloHistorico", "true");
  if (filter?.vista) params.set("vista", filter.vista);
  const query = params.toString();

  const res = await fetch(`${API_URL}/pedidos-b2b/export-xlsx${query ? `?${query}` : ""}`, {
    headers: authHeaders(token),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "No se pudo exportar los pedidos";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
  }

  return res.blob();
}

// --- Pedidos B2B — "Pedidos del día" (/dashboard/pedidos-b2b/dia) ---

export interface PedidoB2bEntregaDiaItem {
  productId: string | null;
  nombreProducto: string;
  precioUnitario: string;
  cantidad: number;
}

// Un pedido activo con sus items ya recortados a un solo día — nunca el
// pedido completo. Ver PedidosB2bService.findEntregasDia en el backend.
export interface PedidoB2bEntregaDia {
  id: string;
  folio: string;
  negocioNombre: string;
  contactoNombre: string;
  contactoTelefono: string;
  estado: PedidoB2bEstado;
  cancelado: boolean;
  // La entrega de ESTE día (id para cerrarla con cerrarEntregaPedidoB2b; las Canceladas no vienen).
  entregaId: string;
  entregaEstado: PedidoB2bEstadoEntrega;
  cerradaAt: string | null;
  atrasada: boolean;
  items: PedidoB2bEntregaDiaItem[];
}

// `fecha` es "YYYY-MM-DD" — el backend resuelve a qué semana/DiaSemana
// pertenece (PedidoB2bItemDia no guarda una fecha real, ver
// resolverSemanaYDia en pedidos-b2b-logica.ts).
export function fetchPedidosB2bDia(token: string, fecha: string) {
  return request<PedidoB2bEntregaDia[]>(`/pedidos-b2b/dia/${encodeURIComponent(fecha)}`, {
    headers: authHeaders(token),
  });
}

// Bypasses request() on purpose, mismo motivo que exportPedidosB2bXlsx — archivo Excel, no JSON.
export async function exportPedidosB2bDiaXlsx(token: string, fecha: string): Promise<Blob> {
  const res = await fetch(`${API_URL}/pedidos-b2b/dia/${encodeURIComponent(fecha)}/export-xlsx`, {
    headers: authHeaders(token),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "No se pudo exportar las entregas del día";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
  }

  return res.blob();
}

// --- Clientes (/dashboard/clientes) ---

export type ClienteCanal = "B2C" | "B2B";
export type ClienteOrdenarPor = "ultimoPedidoAt" | "totalPedidos";

export interface Cliente {
  id: string;
  canal: ClienteCanal;
  // Normalizado por el backend — solo dígitos, últimos 10 (ver
  // normalizarTelefono en el backend). El formato de despliegue con
  // espacios/guiones es responsabilidad de la UI, no de este tipo.
  telefono: string;
  nombre: string;
  correo: string | null;
  primerPedidoAt: string;
  ultimoPedidoAt: string;
  totalPedidos: number;
}

export interface PaginatedClientes {
  data: Cliente[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ListClientesFilter {
  q?: string;
  ordenarPor?: ClienteOrdenarPor;
  orden?: "asc" | "desc";
  // Solo clientes con totalPedidos > 0 (Top clientes); sin esto el directorio incluye a los de 0.
  conPedidos?: boolean;
  page?: number;
  limit?: number;
}

export function fetchClientes(token: string, filter?: ListClientesFilter) {
  const params = new URLSearchParams();
  if (filter?.q) params.set("q", filter.q);
  if (filter?.ordenarPor) params.set("ordenarPor", filter.ordenarPor);
  if (filter?.orden) params.set("orden", filter.orden);
  if (filter?.conPedidos) params.set("conPedidos", "true");
  if (filter?.page) params.set("page", String(filter.page));
  if (filter?.limit) params.set("limit", String(filter.limit));
  const query = params.toString();
  return request<PaginatedClientes>(`/clientes${query ? `?${query}` : ""}`, { headers: authHeaders(token) });
}

// --- Clientes agregado (Dashboard, Módulo 4 Etapa 1) ---
// Distinto del directorio paginado de arriba — alimenta /dashboard, no
// /dashboard/clientes. Ver ClientesController: abiertos a los 3 roles,
// a diferencia de fetchClientes.

export interface ClientesPorDia {
  fecha: string;
  nuevos: number;
  recurrentes: number;
}

export function fetchClientesSummaryDaily(token: string, range: { desde: string; hasta: string }) {
  const params = new URLSearchParams({ desde: range.desde, hasta: range.hasta });
  return request<ClientesPorDia[]>(`/clientes/summary/daily?${params.toString()}`, { headers: authHeaders(token) });
}

export interface ClientesActivos {
  clientesActivos: number;
}

export function fetchClientesActivos(token: string) {
  return request<ClientesActivos>(`/clientes/activos`, { headers: authHeaders(token) });
}

// ---------------------------------------------------------------------------
// Módulo de Lealtad (backend/src/lealtad/) — ver CLAUDE.md.
// ---------------------------------------------------------------------------

export type LoyaltyCardEstado = "EN_PROGRESO" | "PREMIO_DISPONIBLE";

export interface LoyaltyCard {
  id: string;
  tenantId: string;
  clienteId: string;
  // El valor codificado en el QR personal del cliente — se manda como
  // `token` en el body de /lealtad/registrar-compra y /redimir-premio.
  token: string;
  contador: number;
  estado: LoyaltyCardEstado;
  serialNumber: string | null;
  createdAt: string;
  updatedAt: string;
}

// Lo que regresa WalletWallet — puede venir null en los 3 endpoints
// (best-effort en registrar-compra/redimir-premio, y en una alta repetida
// que solo refresca un pase ya existente): el LoyaltyCard siempre se
// actualiza igual del lado de Aelika, el pase visual puede quedarse
// desactualizado hasta el siguiente sello si WalletWallet falló.
// `shareUrl` solo viene en las altas (y en la entrega del link de un teléfono ya
// inscrito); la respuesta de un sello/canje no lo trae, y un `pase` puede
// llegar sin link — siempre validar con linkTarjeta() antes de usarlo.
export interface WalletPassResultado {
  serialNumber: string;
  shareUrl?: string;
  googleSaveUrl?: string;
  applePass?: string;
}

export interface LealtadRespuesta {
  loyaltyCard: LoyaltyCard;
  pase: WalletPassResultado | null;
}

export function altaClienteLealtad(token: string, nombre: string, telefono: string) {
  return request<LealtadRespuesta>("/lealtad/clientes", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ nombre, telefono }),
  });
}

// `qrToken` es LoyaltyCard.token (leído del QR), no confundir con el JWT de
// sesión (`token`, primer parámetro, igual que en el resto de este archivo).
export function registrarCompraLealtad(token: string, qrToken: string) {
  return request<LealtadRespuesta>("/lealtad/registrar-compra", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ token: qrToken }),
  });
}

export function redimirPremioLealtad(token: string, qrToken: string) {
  return request<LealtadRespuesta>("/lealtad/redimir-premio", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ token: qrToken }),
  });
}

// Fila del listado de clientes inscritos (GET /lealtad/clientes). El backend
// nunca manda LoyaltyCard.token aquí (es la credencial del QR) — `id` es
// LoyaltyCard.id, solo como key de la fila. Ya viene en el orden final
// (premio pendiente → último sello → sin sellos, ver
// backend/src/lealtad/clientes-inscritos.ts); el frontend no reordena.
export interface ClienteInscritoLealtad {
  id: string;
  nombre: string;
  telefono: string;
  contador: number;
  estado: LoyaltyCardEstado;
  // null = inscrito, pero sin ningún sello todavía.
  ultimoSelloAt: string | null;
  inscritoAt: string;
}

export function fetchClientesInscritosLealtad(token: string) {
  return request<ClienteInscritoLealtad[]>("/lealtad/clientes", { headers: authHeaders(token) });
}

// Auto-registro público (sin sesión, `/lealtad/[slug]`) — el tenant se
// identifica por el slug de la URL, no por un token de sesión, así que no
// lleva authHeaders como las 3 funciones de arriba.
export function altaClienteLealtadPublico(slug: string, nombre: string, telefono: string) {
  return request<LealtadRespuesta>(`/public/lealtad/tenants/${encodeURIComponent(slug)}/clientes`, {
    method: "POST",
    body: JSON.stringify({ nombre, telefono }),
  });
}

export { ApiError };


// ---------------------------------------------------------------------------
// Clientes B2B (Fase 2): /clientes-b2b (Gerente/Dueño, salvo el selector) y captura de pedidos desde el panel.
// ---------------------------------------------------------------------------

export type ClienteB2bEstadoFiltro = "ACTIVOS" | "BAJA" | "TODOS";
export type ModalidadPagoB2b = "AL_INICIO" | "AL_FINAL";

export interface ClienteB2bFila {
  id: string;
  codigo: string | null;
  nombre: string;
  direccion: string | null;
  descuentoPorcentaje: number | null;
  modalidadPago: ModalidadPagoB2b | null;
  activo: boolean;
  bajaAt: string | null;
  // Resumen semanal por correo del cliente (dato propio, distinto del correo heredado de los pedidos).
  resumenSemanalActivo: boolean;
  resumenSemanalCorreo: string | null;
  // «Entrega confirmada» por correo: interruptor propio, mismo correo que el resumen semanal.
  entregaConfirmadaActivo: boolean;
  telefonoPrincipal: string | null;
  nombreContactoPrincipal: string | null;
  pedidosActivos: number;
  incompleto: boolean;
  createdAt: string;
}

export interface PaginatedClientesB2b {
  data: ClienteB2bFila[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ClienteB2bTelefono {
  id: string;
  telefono: string;
  principal: boolean;
  nombreContacto: string | null;
}

export interface ClienteB2bDetalle {
  id: string;
  codigo: string | null;
  nombre: string;
  direccion: string | null;
  descuentoPorcentaje: number | null;
  modalidadPago: ModalidadPagoB2b | null;
  // true = conserva una modalidad que el negocio ya desactivó en Ajustes → Pagos.
  modalidadInactiva: boolean;
  activo: boolean;
  bajaAt: string | null;
  resumenSemanalActivo: boolean;
  resumenSemanalCorreo: string | null;
  // «Entrega confirmada» por correo: interruptor propio, mismo correo que el resumen semanal.
  entregaConfirmadaActivo: boolean;
  pedidosActivos: number;
  incompleto: boolean;
  totalPedidos: number;
  ultimoPedidoAt: string | null;
  createdAt: string;
  telefonos: ClienteB2bTelefono[];
}

// Selector de la captura de pedidos (los 3 roles): solo lo mínimo de los clientes activos.
export interface ClienteB2bSelectorItem {
  id: string;
  nombre: string;
  codigo: string | null;
  descuentoPorcentaje: number | null;
}

export interface TelefonoClienteB2bInput {
  telefono: string;
  principal?: boolean;
  nombreContacto?: string;
}

export interface CreateClienteB2bPayload {
  nombre: string;
  direccion: string;
  descuentoPorcentaje?: number;
  // Obligatoria, y debe estar activa en Ajustes → Pagos.
  modalidadPago: ModalidadPagoB2b;
  telefonos: TelefonoClienteB2bInput[];
  resumenSemanalActivo?: boolean;
  resumenSemanalCorreo?: string | null;
  entregaConfirmadaActivo?: boolean;
}

export interface UpdateClienteB2bPayload {
  nombre?: string;
  direccion?: string;
  // null borra el descuento. La modalidad no se puede borrar: se omite para no tocarla.
  descuentoPorcentaje?: number | null;
  modalidadPago?: ModalidadPagoB2b;
  // El interruptor solo puede encenderse con correo; null/"" borra el correo (y apaga el envío).
  resumenSemanalActivo?: boolean;
  resumenSemanalCorreo?: string | null;
  entregaConfirmadaActivo?: boolean;
}

export function fetchClientesB2b(
  token: string,
  filtros: { q?: string; estado?: ClienteB2bEstadoFiltro; page?: number; limit?: number } = {},
) {
  const params = new URLSearchParams();
  if (filtros.q) params.set("q", filtros.q);
  if (filtros.estado) params.set("estado", filtros.estado);
  if (filtros.page) params.set("page", String(filtros.page));
  if (filtros.limit) params.set("limit", String(filtros.limit));
  const query = params.toString();
  return request<PaginatedClientesB2b>(`/clientes-b2b${query ? `?${query}` : ""}`, { headers: authHeaders(token) });
}

export function fetchClientesB2bSelector(token: string) {
  return request<ClienteB2bSelectorItem[]>("/clientes-b2b/selector", { headers: authHeaders(token) });
}

export function fetchClienteB2b(token: string, id: string) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}`, { headers: authHeaders(token) });
}

// Historial de solo lectura del cliente B2B (Gerente/Dueño): lista ligera de pedidos y, aparte, las entregas de UN pedido.
export interface ClienteB2bPedidoFila {
  id: string;
  folio: string;
  semanaInicio: string | null;
  estado: PedidoB2bEstado;
  estadoPago: PedidoB2bEstadoPago;
  cancelado: boolean;
  canceladoAt: string | null;
  totalPiezas: number;
  total: string;
  createdAt: string;
}

export interface PaginatedClienteB2bPedidos {
  data: ClienteB2bPedidoFila[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ClienteB2bEntregaHistorial {
  id: string;
  fecha: string;
  dia: DiaSemanaPedidoB2b;
  estado: PedidoB2bEstadoEntrega;
  cerradaAt: string | null;
  atrasada: boolean;
  // precioUnitario: precio de lista del pedido (antes del descuento) para el importe de la línea.
  productos: { nombreProducto: string; precioUnitario: string; cantidad: number }[];
}

export function fetchPedidosClienteB2b(token: string, clienteId: string, page: number, limit = 20) {
  return request<PaginatedClienteB2bPedidos>(`/clientes-b2b/${clienteId}/pedidos?page=${page}&limit=${limit}`, {
    headers: authHeaders(token),
  });
}

export function fetchEntregasPedidoClienteB2b(token: string, clienteId: string, pedidoId: string) {
  return request<{ entregas: ClienteB2bEntregaHistorial[] }>(`/clientes-b2b/${clienteId}/pedidos/${pedidoId}/entregas`, {
    headers: authHeaders(token),
  });
}

/** Lo que el alta y la ficha del cliente necesitan del negocio: qué modalidades de cobro están activas. */
export function fetchClientesB2bConfig(token: string) {
  return request<{ modalidadesActivas: ModalidadPagoB2b[] }>("/clientes-b2b/config", { headers: authHeaders(token) });
}

export function createClienteB2b(token: string, payload: CreateClienteB2bPayload) {
  return request<ClienteB2bDetalle>("/clientes-b2b", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function updateClienteB2b(token: string, id: string, payload: UpdateClienteB2bPayload) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function bajaClienteB2b(token: string, id: string) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}/baja`, { method: "POST", headers: authHeaders(token) });
}

export function reactivarClienteB2b(token: string, id: string) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}/reactivar`, { method: "POST", headers: authHeaders(token) });
}

export function agregarTelefonoClienteB2b(token: string, id: string, payload: TelefonoClienteB2bInput) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}/telefonos`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function editarTelefonoClienteB2b(
  token: string,
  id: string,
  telefonoId: string,
  payload: { telefono?: string; nombreContacto?: string | null },
) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}/telefonos/${telefonoId}`, {
    method: "PATCH",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export function cambiarPrincipalClienteB2b(token: string, id: string, telefonoId: string) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}/telefonos/${telefonoId}/principal`, {
    method: "POST",
    headers: authHeaders(token),
  });
}

export function quitarTelefonoClienteB2b(token: string, id: string, telefonoId: string) {
  return request<ClienteB2bDetalle>(`/clientes-b2b/${id}/telefonos/${telefonoId}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export interface CreatePedidoB2bPayload {
  clienteId: string;
  semanaInicio: string;
  items: PedidoB2bItemInput[];
  notaCliente?: string;
}

// Captura por teléfono (los 3 roles). 409 si el cliente está de baja o ya tiene pedido esa semana.
export function createPedidoB2b(token: string, payload: CreatePedidoB2bPayload) {
  return request<PedidoB2bDetalle>("/pedidos-b2b", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

// Aviso previo de la captura: el pedido (no cancelado) que el cliente ya tiene esa semana, o null.
export function fetchPedidoB2bExistente(token: string, clienteId: string, semanaInicio: string) {
  const params = new URLSearchParams({ clienteId, semanaInicio });
  return request<{ id: string; folio: string } | null>(`/pedidos-b2b/existente?${params.toString()}`, {
    headers: authHeaders(token),
  });
}

// Sube la foto de un producto a R2 y regresa su URL pública. Multipart: sin Content-Type manual (el navegador pone el boundary).
export async function uploadProductImage(token: string, file: File): Promise<{ url: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_URL}/products/imagen`, { method: "POST", headers: authHeaders(token), body: form });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = body?.message ?? "No se pudo subir la imagen";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status, body?.code);
  }
  return body as { url: string };
}


// ---------------------------------------------------------------------------
// Adopción (solo Dueño, solo mayoreo). Solo lectura.
// ---------------------------------------------------------------------------

export type AdopcionEstadoSemana = "PIDIO" | "SIN_CONFIRMAR" | "CANCELADO" | "NO_HA_PEDIDO_HABITUAL" | "NO_HA_PEDIDO";
export type AdopcionEtapa = "SIN_ACTIVIDAD" | "ACCEDIO" | "HIZO_PEDIDO" | "PIDE_CON_REGULARIDAD";

export interface AdopcionOrigen {
  casos: number;
  portal: number;
  panel: number;
  porcentajePortal: number | null;
  porcentajePanel: number | null;
}

export interface AdopcionClienteFila {
  id: string;
  nombre: string;
  codigo: string | null;
  estado: AdopcionEstadoSemana;
  etapa: AdopcionEtapa;
  ultimoAccesoAt: string | null;
  primerPedidoAt: string | null;
  pedidosUltimas4Semanas: number;
  modificadoSinReconfirmar: boolean;
  pedidoId: string | null;
  folio: string | null;
  origen: AdopcionOrigen;
}

export interface AdopcionClientes {
  semana: { inicio: string; fin: string; esActual: boolean; esProxima: boolean; enCurso: string; proxima: string };
  avisos: { confirmadoAtDesde: string | null };
  resumen: {
    totalClientes: number;
    pidieron: number;
    sinConfirmar: number;
    habitualesSinPedir: number;
    cancelaron: number;
    porEstado: Record<AdopcionEstadoSemana, number>;
  };
  clientes: AdopcionClienteFila[];
  canceladosDespuesDeConfirmar: {
    pedidoId: string;
    folio: string;
    cliente: string;
    confirmadoAt: string;
    canceladoAt: string | null;
  }[];
  origen: AdopcionOrigen;
}

export interface AdopcionInterno {
  hoy: string;
  semanaEnCurso: string;
  avisos: { confirmadoAtDesde: string | null };
  sinConfirmar: {
    total: number;
    items: {
      pedidoId: string;
      folio: string;
      cliente: string;
      semana: string;
      recibidoAt: string;
      horasEspera: number;
      deSemanaPasada: boolean;
    }[];
  };
  entregasAtrasadas: {
    total: number;
    items: { entregaId: string; pedidoId: string; folio: string; cliente: string; fecha: string; diasAtraso: number }[];
  };
  semanasPasadasSinCompletar: {
    total: number;
    items: { pedidoId: string; folio: string; cliente: string; semana: string; estado: string }[];
  };
  tiempos: {
    ventanaDias: number;
    pedidosEnVentana: number;
    recibidoAConfirmado: { casos: number; medianaHoras: number | null; maximoHoras: number | null };
    puntualidad: { casos: number; aTiempo: number; despues: number; sinDato: number; porcentajeATiempo: number | null };
    noRecogidas: number;
  };
}

export function fetchAdopcionClientes(token: string, semana?: string) {
  const q = semana ? `?semana=${encodeURIComponent(semana)}` : "";
  return request<AdopcionClientes>(`/adopcion/clientes${q}`, { headers: authHeaders(token) });
}

export function fetchAdopcionInterno(token: string) {
  return request<AdopcionInterno>("/adopcion/interno", { headers: authHeaders(token) });
}

// ---------------------------------------------------------------------------
// Marca del negocio (logo y color). La ve todo el equipo; solo el Admin la cambia.
// ---------------------------------------------------------------------------

export interface MarcaNegocio {
  nombre: string;
  slug: string;
  tipoStorefront: TipoStorefront;
  logoUrl: string | null;
  colorMarca: ColorMarca | null;
  pasoAlta: number | null;
}

export function fetchMarca(token: string) {
  return request<MarcaNegocio>("/tenant/marca", { headers: authHeaders(token) });
}

export function actualizarMarca(token: string, payload: { colorMarca: ColorMarca; terminarPasoAlta?: boolean }) {
  return request<MarcaNegocio>("/tenant/marca", { method: "PATCH", headers: authHeaders(token), body: JSON.stringify(payload) });
}

export function quitarLogo(token: string) {
  return request<MarcaNegocio>("/tenant/marca/logo", { method: "DELETE", headers: authHeaders(token) });
}

// Multipart: sin Content-Type manual (el navegador pone el boundary).
export async function subirLogo(token: string, file: File): Promise<MarcaNegocio> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_URL}/tenant/marca/logo`, { method: "POST", headers: authHeaders(token), body: form });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) avisarSesionInvalida();
    const message = res.status === 413 ? MSG_LOGO_INVALIDO : (body?.message ?? "No se pudo subir la imagen");
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status, body?.code);
  }
  return body as MarcaNegocio;
}

// ---------------------------------------------------------------------------
// Paso 5 del alta: «Cómo vendes» (recoger en tienda). Solo el Admin.
// ---------------------------------------------------------------------------

export interface ReglasVenta {
  horarioAtencion: HorarioSemana;
  anticipacionPickupMinutos: number;
  diasMaxAgendarPickup: number;
}

export interface VentaAlta extends Omit<ReglasVenta, "horarioAtencion"> {
  horarioAtencion: HorarioSemana | null;
  /** false = todavía no hay nada elegido. */
  configurado: boolean;
  /** Paso pendiente del alta; null = ya no está en el alta. */
  pasoAlta: number | null;
}

export function fetchVenta(token: string) {
  return request<VentaAlta>("/tenant/alta/venta", { headers: authHeaders(token) });
}

export function guardarVenta(token: string, payload: ReglasVenta) {
  return request<VentaAlta>("/tenant/alta/venta", { method: "PUT", headers: authHeaders(token), body: JSON.stringify(payload) });
}

// ---------------------------------------------------------------------------
// Paso 6 del alta: «Cómo cobras». Solo el Admin.
// ---------------------------------------------------------------------------

export interface CobroAlta {
  aceptaEfectivo: boolean;
  aceptaTarjeta: boolean;
  stripeCuenta: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  stripeDisponible: boolean;
  /** Paso pendiente del alta; null = ya no está en el alta. */
  pasoAlta: number | null;
}

export function fetchCobro(token: string) {
  return request<CobroAlta>("/tenant/alta/cobro", { headers: authHeaders(token) });
}

export function guardarCobro(token: string, payload: { aceptaEfectivo: boolean; aceptaTarjeta: boolean }) {
  return request<CobroAlta>("/tenant/alta/cobro", { method: "PUT", headers: authHeaders(token), body: JSON.stringify(payload) });
}

// --- Avisos de pedido nuevo (paso 7 del alta, Ajustes → Notificaciones y alerta del panel) ---

export interface EstadoAvisoPedidoNuevo {
  /** false = este tipo de negocio no usa «Pedido recibido»: no se alerta. */
  aplica: boolean;
  algunCanal: boolean;
  /** `bloqueado`: guardar los avisos no puede encenderlo sin cambiar otros envíos. */
  correo: { activo: boolean; destino: string; bloqueado: boolean };
  telegram: { activo: boolean; bloqueado: boolean; conectado: boolean; disponible: boolean; canalId: string | null };
}

export type AvisosAlta = EstadoAvisoPedidoNuevo & { pasoAlta: number | null };

export interface EleccionAvisos {
  correo: boolean;
  correoDestino: string;
  telegram: boolean;
}

export function fetchAvisosAlta(token: string) {
  return request<AvisosAlta>("/tenant/alta/avisos", { headers: authHeaders(token) });
}

export function guardarAvisosAlta(token: string, payload: EleccionAvisos) {
  return request<AvisosAlta>("/tenant/alta/avisos", { method: "PUT", headers: authHeaders(token), body: JSON.stringify(payload) });
}

export function fetchAvisoPedidoNuevo(token: string) {
  return request<EstadoAvisoPedidoNuevo>("/notificaciones/pedido-nuevo", { headers: authHeaders(token) });
}

export function guardarAvisoPedidoNuevo(token: string, payload: EleccionAvisos) {
  return request<EstadoAvisoPedidoNuevo>("/notificaciones/pedido-nuevo", {
    method: "PUT",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

// Pasos 8 a 10 del alta y «Mi liga y QR».
export interface PlanPublico {
  id: string;
  nombre: string;
  precioMensual: string;
}

export interface PruebaGratis {
  dias: number;
  /** Fecha en que termina si publica ahora (ISO). */
  termina: string;
}

export interface PlanAlta {
  planes: PlanPublico[];
  planId: string | null;
  /** null = sin prueba gratis: no se promete ninguna. */
  prueba: PruebaGratis | null;
  pasoAlta: number | null;
}

export interface PasoFaltante {
  paso: number;
  titulo: string;
}

export interface RevisionAlta {
  email: string;
  negocio: { nombre: string; giro: string | null };
  url: string;
  marca: { color: string | null; logoUrl: string | null };
  venta: { horarioAtencion: HorarioSemana | null; anticipacionPickupMinutos: number; diasMaxAgendarPickup: number };
  cobro: { efectivo: boolean; tarjeta: boolean; tarjetaPendiente: boolean };
  avisos: { correo: string | null; telegram: boolean; telegramConectado: boolean };
  plan: { nombre: string; precioMensual: string } | null;
  prueba: PruebaGratis | null;
  faltan: PasoFaltante[];
  estadoTienda: EstadoTienda;
  pasoAlta: number | null;
}

export interface TiendaPublica {
  aplica: boolean;
  estadoTienda: EstadoTienda;
  url: string;
  slug: string;
  tieneProductos: boolean;
  pasoAlta: number | null;
}

export function fetchTienda(token: string) {
  return request<TiendaPublica>("/tenant/tienda", { headers: authHeaders(token) });
}

export function fetchPlanAlta(token: string) {
  return request<PlanAlta>("/tenant/alta/plan", { headers: authHeaders(token) });
}

export function elegirPlanAlta(token: string, planId: string | null) {
  return request<PlanAlta>("/tenant/alta/plan", { method: "PUT", headers: authHeaders(token), body: JSON.stringify({ planId }) });
}

export function fetchRevisionAlta(token: string) {
  return request<RevisionAlta>("/tenant/alta/revision", { headers: authHeaders(token) });
}

export function cambiarNombreAlta(token: string, nombre: string) {
  return request<{ nombre: string }>("/tenant/alta/negocio", { method: "PATCH", headers: authHeaders(token), body: JSON.stringify({ nombre }) });
}

export function publicarDespues(token: string) {
  return request<TiendaPublica>("/tenant/alta/publicar-despues", { method: "POST", headers: authHeaders(token) });
}

// ── Gimnasio (docs/gimnasio.md). Fechas y horas llegan ya en hora de Ciudad de México. ──

export interface PaqueteGimnasio {
  id: string;
  nombre: string;
  /** null = ilimitadas. */
  clases: number | null;
  vigenciaDias: number;
  precio: string;
  aceptaTarjeta: boolean;
  aceptaEfectivo: boolean;
  limitePorPersona: number | null;
  visible: boolean;
  masElegido: boolean;
  esPrueba: boolean;
}

export type PaqueteGimnasioPayload = Omit<PaqueteGimnasio, "id" | "vigenciaDias" | "precio"> & { precio: number };

export interface Disciplina {
  id: string;
  nombre: string;
  /** Clases por venir. */
  clases: number;
}

/** Estado de la lista de asistencia (etapa 3b). */
export type EstadoLista = "SIN_LISTA" | "NO_ABIERTA" | "ABIERTA" | "CERRADA";

export type EstadoClase = "PROXIMA" | "LLENA" | "EN_CURSO" | "TERMINADA" | "CANCELADA";

export interface ClaseGimnasio {
  id: string;
  disciplinaId: string;
  disciplina: string;
  instructor: string;
  fecha: string;
  hora: string;
  horaFin: string;
  duracionMinutos: number;
  cupo: number;
  ocupados: number;
  estado: EstadoClase;
  lista: EstadoLista;
  /** `dias`: 1 = lunes … 7 = domingo. */
  /** `hasta`: fecha de la última clase de la serie que no está cancelada; null = no queda ninguna. */
  serie: { dias: number[]; hasta: string | null } | null;
  /** Solo en «Hoy»: quién tiene lugar. */
  reservaciones?: { id: string; socioId: string; socio: string; asistencia: Asistencia | null }[];
}

export interface SemanaClases {
  hoy: string;
  desde: string;
  /** Último día con una clase por venir; null = no hay ninguna. */
  cargadasHasta: string | null;
  clases: ClaseGimnasio[];
}

export interface DatosClase {
  disciplinaId: string;
  instructor: string;
  cupo: number;
  duracionMinutos: number;
  hora: string;
}

export type PeriodoSerie = "UNA_SEMANA" | "DOS_SEMANAS" | "UN_MES" | "DOS_MESES";

export type AlcanceClase = "SOLO" | "SIGUIENTES";

export interface AjustesGimnasio {
  nombre: string;
  colorMarca: "AZUL" | "VIOLETA" | "ROSA" | "TINTA" | null;
  horasCancelacion: number;
  /** Recepción: lo ve el socio en la tienda. Vacío o null = no se muestra. */
  direccion: string | null;
  telefono: string | null;
  horario: HorarioSemana;
  /** Logo de la tienda y el fondo detrás de él (null = sin fondo). Se cambian con sus propias rutas. */
  logoUrl?: string | null;
  logoFondo?: "CLARO" | "OSCURO" | null;
}

const conCuerpo = (token: string, method: string, body?: unknown) => ({
  method,
  headers: authHeaders(token),
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

// ── Gimnasio, etapa 2 (Recepción): socios y compras de paquete. ──

export type EstadoSocio = "SIN_PAQUETE" | "VENCIDO" | "SIN_CLASES" | "POR_VENCER" | "ACTIVO" | "PRUEBA";
export type EstadoCompraPaquete = "CONFIRMADA" | "EN_COLA" | "VENCIDA" | "DESHECHA" | "ANULADA";

export interface SocioGimnasio {
  id: string;
  nombre: string;
  /** 10 dígitos. */
  telefono: string;
}

export interface SocioEnLista extends SocioGimnasio {
  estado: EstadoSocio;
  /** El activo, o el último que tuvo. `clasesRestantes` null = ilimitado. */
  paquete: { id: string; nombre: string; clasesRestantes: number | null; ilimitado: boolean; venceEl: string } | null;
}

export interface ListaSocios {
  total: number;
  pagina: number;
  porPagina: number;
  paginas: number;
  socios: SocioEnLista[];
}

export interface CompraPaqueteVista {
  id: string;
  paquete: string;
  precio: string;
  clasesTotales: number | null;
  clasesUsadas: number;
  clasesRestantes: number | null;
  vigenciaDias: number;
  estado: EstadoCompraPaquete;
  inicioDia: string | null;
  finDia: string | null;
  /** Solo en cola: no hay fecha fija, puede empezar antes si el activo se agota. */
  empiezaComoMaximoEl: string | null;
  /** Fin de vigencia ampliado por clases canceladas por el gimnasio; null = sin ampliación. */
  vigenciaExtendidaHasta: string | null;
  confirmadaEl: string;
  confirmadaHora: string;
  confirmadaPor: string | null;
  /** Etapa 5a: «EN_LINEA» = el propio socio la pagó con tarjeta; «RECEPCION» = la registró el personal. */
  origen?: "RECEPCION" | "EN_LINEA";
  esPrueba?: boolean;
  cierre: { fecha: string; motivo: string | null; por: string | null } | null;
  /** Etapa 5b: el cobro con tarjeta de esta compra (solo en la ficha del socio) y qué se puede hacer con él. */
  pago?: { id: string; estado: EstadoPagoPanel; accion: AccionPago } | null;
}

export type EstadoReservacion = "ACTIVA" | "CANCELADA_DEVUELTA" | "CANCELADA_PERDIDA" | "CLASE_CANCELADA" | "COMPRA_ANULADA";

export interface ReservacionDeSocio {
  id: string;
  claseId: string;
  disciplina: string;
  instructor: string;
  fecha: string;
  hora: string;
  paquete: string;
  estado: EstadoReservacion;
  cancelacionLibre: boolean;
  puedeCancelar: boolean;
  /** Ya tiene asistencia marcada en la lista: no se cancela mientras tenga marca. */
  marcada: boolean;
  /** Inicio de la clase (instante ISO). */
  inicio: string;
  /** Si se cancelara ahora, ¿la clase vuelve al paquete? */
  devolveria: boolean;
  horasCancelacion: number;
  motivo: string | null;
}

export interface DetalleSocio extends SocioGimnasio {
  creadoEl: string;
  estado: EstadoSocio;
  activa: CompraPaqueteVista | null;
  enCola: CompraPaqueteVista | null;
  compras: CompraPaqueteVista[];
  reservaciones: ReservacionDeSocio[];
}

export interface AgendaGimnasio {
  hoy: string;
  /** Último día que se puede reservar. */
  hasta: string;
  clases: (ClaseGimnasio & { reservadaPorSocio: boolean })[];
}

export interface ReservacionHecha {
  id: string;
  claseId: string;
  socioId: string;
  disciplina: string;
  fecha: string;
  hora: string;
  estado: EstadoReservacion;
  paquete: string;
  clasesRestantes: number | null;
}

export interface PaqueteVendible {
  id: string;
  nombre: string;
  clases: number | null;
  precio: string;
  vigenciaDias: number;
}

export type DatosSocio = { nombre: string; telefono: string };

export type DatosCompra = { paqueteId: string; llave: string; solicitudId?: string } & ({ socioId: string; socio?: undefined } | { socio: DatosSocio; socioId?: undefined });

/** Un paquete que el socio pidió en la tienda para pagarlo en recepción. */
export interface SolicitudPanel {
  id: string;
  paqueteId: string;
  paquete: string;
  precio: string;
  clases: number | null;
  vigenciaDias: number;
  pidioEl: string;
  pagarAntesDel: string;
  socio: SocioGimnasio;
  caduca: "HOY" | "MANANA" | null;
  /** null con `impedimento`: ya no se puede confirmar. */
  seActiva: "HOY" | "COLA" | null;
  impedimento: string | null;
}

export const fetchSolicitudes = (token: string, socioId?: string) =>
  request<SolicitudPanel[]>(`/gimnasio/solicitudes${socioId ? `?socioId=${socioId}` : ""}`, { headers: authHeaders(token) });
export const fetchSolicitudesResumen = (token: string) =>
  request<{ pendientes: number }>("/gimnasio/solicitudes/resumen", { headers: authHeaders(token) });
export const confirmarSolicitud = (token: string, id: string) =>
  request<{ socio: { id: string; nombre: string }; compra: CompraPaqueteVista }>(`/gimnasio/solicitudes/${id}/confirmar`, conCuerpo(token, "POST", {}));
export const descartarSolicitud = (token: string, id: string, motivo?: string) =>
  request<{ ok: true }>(`/gimnasio/solicitudes/${id}/descartar`, conCuerpo(token, "POST", motivo ? { motivo } : {}));

export const fetchSocios = (token: string, { q, pagina }: { q?: string; pagina?: number } = {}) => {
  const params = new URLSearchParams();
  if (q?.trim()) params.set("q", q.trim());
  if (pagina && pagina > 1) params.set("pagina", String(pagina));
  const cola = params.toString();
  return request<ListaSocios>(`/gimnasio/socios${cola ? `?${cola}` : ""}`, { headers: authHeaders(token) });
};
export const fetchSocio = (token: string, id: string) => request<DetalleSocio>(`/gimnasio/socios/${id}`, { headers: authHeaders(token) });
export const crearSocio = (token: string, datos: DatosSocio) => request<SocioGimnasio>("/gimnasio/socios", conCuerpo(token, "POST", datos));
export const corregirSocio = (token: string, id: string, datos: DatosSocio) =>
  request<SocioGimnasio>(`/gimnasio/socios/${id}`, conCuerpo(token, "PATCH", datos));
export const fetchPaquetesVendibles = (token: string) => request<PaqueteVendible[]>("/gimnasio/paquetes-vendibles", { headers: authHeaders(token) });
export const registrarCompra = (token: string, datos: DatosCompra) =>
  request<{ socio: SocioGimnasio; compra: CompraPaqueteVista; enCola: boolean; reutilizada: boolean }>("/gimnasio/compras", conCuerpo(token, "POST", datos));
export const deshacerCompra = (token: string, id: string, motivo: string) =>
  request<{ ok: true }>(`/gimnasio/compras/${id}/deshacer`, conCuerpo(token, "POST", { motivo }));
export const anularCompra = (token: string, id: string, motivo: string) =>
  request<{ ok: true }>(`/gimnasio/compras/${id}/anular`, conCuerpo(token, "POST", { motivo }));

export const fetchGimnasioHoy = (token: string, dia?: string) =>
  request<SemanaClases>(`/gimnasio/hoy${dia ? `?dia=${dia}` : ""}`, { headers: authHeaders(token) });

// ── Gimnasio, etapa 3b: pase de lista. ──
export type Asistencia = "ASISTIO" | "NO_ASISTIO";
export interface PersonaDeLista {
  id: string;
  socioId: string;
  nombre: string;
  telefono: string;
  paquete: string;
  asistencia: Asistencia | null;
  marcadaPor: "PERSONA" | "SISTEMA" | null;
  agregadaEnRecepcion: boolean;
}
export interface ListaDeClase {
  clase: { id: string; disciplina: string; instructor: string; fecha: string; hora: string; horaFin: string; cupo: number; ocupados: number; cancelada: boolean };
  estado: EstadoLista;
  cerradaA: string | null;
  conteo: { total: number; asistieron: number; noAsistieron: number; sinMarcar: number };
  personas: PersonaDeLista[];
}
export const fetchListaDeClase = (token: string, claseId: string) =>
  request<ListaDeClase>(`/gimnasio/clases/${claseId}/lista`, { headers: authHeaders(token) });
export const marcarAsistencia = (token: string, reservacionId: string, asistencia: Asistencia | null) =>
  request<{ id: string; asistencia: Asistencia | null }>(`/gimnasio/reservaciones/${reservacionId}/asistencia`, conCuerpo(token, "PATCH", { asistencia }));
export const cerrarListaDeClase = (token: string, claseId: string) =>
  request<{ cerrada: true; sinMarcar: number }>(`/gimnasio/clases/${claseId}/lista/cerrar`, conCuerpo(token, "POST", {}));
export const reabrirListaDeClase = (token: string, claseId: string) =>
  request<{ reabierta: true }>(`/gimnasio/clases/${claseId}/lista/reabrir`, conCuerpo(token, "POST", {}));
export const agregarALista = (token: string, claseId: string, socioId: string) =>
  request<{ id: string }>(`/gimnasio/clases/${claseId}/lista/agregar`, conCuerpo(token, "POST", { socioId }));
export const quitarDeLista = (token: string, reservacionId: string) =>
  request<{ quitada: true }>(`/gimnasio/reservaciones/${reservacionId}/quitar`, conCuerpo(token, "POST", {}));
export const fetchClasesGimnasio = (token: string, desde?: string) =>
  request<SemanaClases>(`/gimnasio/clases${desde ? `?desde=${desde}` : ""}`, { headers: authHeaders(token) });
export const fetchAgendaGimnasio = (token: string, socioId?: string) =>
  request<AgendaGimnasio>(`/gimnasio/agenda${socioId ? `?socioId=${socioId}` : ""}`, { headers: authHeaders(token) });
export const reservarClase = (token: string, datos: { socioId: string; claseId: string; llave: string }) =>
  request<{ reservacion: ReservacionHecha; reutilizada: boolean }>("/gimnasio/reservaciones", conCuerpo(token, "POST", datos));
export const cancelarReservacion = (token: string, id: string, datos: { devolver?: boolean; motivo?: string } = {}) =>
  request<{ reservacion: ReservacionHecha; devuelta: boolean; indulto: boolean }>(`/gimnasio/reservaciones/${id}/cancelar`, conCuerpo(token, "POST", datos));
export const crearClaseGimnasio = (token: string, datos: DatosClase & { fecha: string; dias?: number[]; periodo?: PeriodoSerie; confirmarMismaHora?: boolean }) =>
  request<{ creadas: number }>("/gimnasio/clases", conCuerpo(token, "POST", datos));
export const editarClaseGimnasio = (token: string, id: string, datos: DatosClase & { alcance: AlcanceClase; fecha?: string; confirmarReservaciones?: boolean }) =>
  request<{ ok: true }>(`/gimnasio/clases/${id}`, conCuerpo(token, "PATCH", datos));
export const cancelarClaseGimnasio = (token: string, id: string, alcance: AlcanceClase) =>
  request<{ ok: true; devueltas: number }>(`/gimnasio/clases/${id}/cancelar`, conCuerpo(token, "POST", { alcance }));

export const fetchPaquetes = (token: string) => request<PaqueteGimnasio[]>("/gimnasio/paquetes", { headers: authHeaders(token) });
export const crearPaquete = (token: string, datos: PaqueteGimnasioPayload) =>
  request<PaqueteGimnasio>("/gimnasio/paquetes", conCuerpo(token, "POST", datos));
export const editarPaquete = (token: string, id: string, datos: PaqueteGimnasioPayload) =>
  request<PaqueteGimnasio>(`/gimnasio/paquetes/${id}`, conCuerpo(token, "PATCH", datos));
export const ordenarPaquetes = (token: string, ids: string[]) =>
  request<PaqueteGimnasio[]>("/gimnasio/paquetes/orden", conCuerpo(token, "PUT", { ids }));

export const fetchDisciplinas = (token: string) => request<Disciplina[]>("/gimnasio/disciplinas", { headers: authHeaders(token) });
export const crearDisciplina = (token: string, nombre: string) =>
  request<Disciplina>("/gimnasio/disciplinas", conCuerpo(token, "POST", { nombre }));
export const renombrarDisciplina = (token: string, id: string, nombre: string) =>
  request<{ id: string }>(`/gimnasio/disciplinas/${id}`, conCuerpo(token, "PATCH", { nombre }));
export const quitarDisciplina = (token: string, id: string) =>
  request<{ ok: true }>(`/gimnasio/disciplinas/${id}`, conCuerpo(token, "DELETE"));

// ── Gimnasio, etapa 5a: Stripe del gimnasio y reembolsos automáticos. ──

export type EstadoStripeGimnasio = "SIN_CONECTAR" | "EN_PROCESO" | "CONECTADA";
export interface StripeGimnasio {
  estado: EstadoStripeGimnasio;
  /** null = no se pudo consultar a Stripe. */
  depositosHabilitados: boolean | null;
  /** false = este entorno no tiene Stripe (típico en local). */
  configurado: boolean;
}
export interface ReembolsoAutomatico {
  id: string;
  socio: string;
  paquete: string;
  precio: string;
  motivo: string;
  mensaje: string;
  fecha: string;
  reembolsado: boolean;
}
export const fetchStripeGimnasio = (token: string) =>
  request<StripeGimnasio>("/gimnasio/ajustes/pagos", { headers: authHeaders(token) });
export const conectarStripeGimnasio = (token: string) =>
  request<{ url: string }>("/gimnasio/ajustes/pagos/conectar", conCuerpo(token, "POST", {}));
export const fetchReembolsosAutomaticos = (token: string) =>
  request<ReembolsoAutomatico[]>("/gimnasio/reembolsos-automaticos", { headers: authHeaders(token) });

// ── Gimnasio, etapa 5b: Pagos, reembolsos y disputas (solo Gerente y Dueño). ──
export type CanalDePago = "EN_LINEA" | "RECEPCION";
export type EstadoPagoPanel = "PAGADO" | "EN_REEMBOLSO" | "REEMBOLSADO" | "REEMBOLSADO_FUERA" | "EN_DISPUTA" | "DISPUTA_PERDIDA" | "ANULADO" | "DESHECHO";
export type AccionPago = "REEMBOLSAR" | "ANULAR" | "REVISAR" | null;
export interface FilaDePago {
  id: string;
  socio: { id: string; nombre: string; telefono: string };
  paquete: string;
  monto: string;
  reembolsado: string;
  fecha: string;
  hora: string;
  estado: EstadoPagoPanel;
  metodo: "TARJETA" | "EFECTIVO";
  confirmadaPor: string | null;
  compraId: string | null;
  paqueteActivo: boolean;
  accion: AccionPago;
  notas: string[];
  aviso: string | null;
}
export interface ListaDePagos {
  desde: string;
  hasta: string;
  pagina: number;
  porPagina: number;
  total: number;
  totales: { cobrado: string; reembolsado: string; perdidoEnDisputas: string; neto: string };
  filas: FilaDePago[];
}
export interface DisputaAbierta {
  id: string;
  socio: string;
  paquete: string;
  precio: string;
}
export const fetchPagosGimnasio = (token: string, f: { canal: CanalDePago; desde?: string; hasta?: string; estado?: string; q?: string; pagina?: number }) => {
  const cola = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();
  return request<ListaDePagos>(`/gimnasio/pagos?${cola}`, { headers: authHeaders(token) });
};
export const fetchDisputasAbiertas = (token: string) => request<DisputaAbierta[]>("/gimnasio/pagos/disputas", { headers: authHeaders(token) });
export const reembolsarPagoGimnasio = (token: string, id: string, motivo: string) =>
  request<{ estado: "REEMBOLSADO" | "ANULADO" | "EN_CURSO"; mensaje: string }>(`/gimnasio/pagos/${id}/reembolsar`, conCuerpo(token, "POST", { motivo, confirmar: true }));

// Multipart: sin Content-Type manual (el navegador pone el boundary). Sin archivo solo cambia el fondo.
export async function guardarLogoGimnasio(token: string, archivo: File | null, fondo: "CLARO" | "OSCURO" | null): Promise<AjustesGimnasio> {
  const form = new FormData();
  if (archivo) form.append("file", archivo);
  form.append("fondo", fondo ?? "NINGUNO");
  const res = await fetch(`${API_URL}/gimnasio/ajustes/logo`, { method: "POST", headers: authHeaders(token), body: form });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) avisarSesionInvalida();
    const message = body?.message ?? "No se pudo subir la imagen";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status, body?.code);
  }
  return body as AjustesGimnasio;
}
export const quitarLogoGimnasio = (token: string) => request<AjustesGimnasio>("/gimnasio/ajustes/logo", { method: "DELETE", headers: authHeaders(token) });

export const fetchAjustesGimnasio = (token: string) => request<AjustesGimnasio>("/gimnasio/ajustes", { headers: authHeaders(token) });
export const guardarAjustesGimnasio = (token: string, datos: Omit<AjustesGimnasio, "colorMarca"> & { colorMarca?: AjustesGimnasio["colorMarca"] }) =>
  request<AjustesGimnasio>("/gimnasio/ajustes", conCuerpo(token, "PATCH", { ...datos, colorMarca: datos.colorMarca ?? undefined }));
