import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  Cliente,
  ClienteCanal,
  PedidoB2bModoCobro,
  Prisma,
  TipoStorefront,
} from '../../generated/prisma/client';
import { normalizarTelefono } from '../common/telefono';
import { TIPOS_COMERCIO, exigirTipo } from '../common/tipo-negocio';
import { validarModalidadCliente } from '../common/modalidades-cobro';

/**
 * Base de los clientes B2B (extienden Cliente con canal = B2B; ver docs/diseno-operacion.md). Las reglas que no
 * dependen de HTTP viven aquí para que el servicio de la API (entrega 2c) y los seeds usen exactamente las mismas.
 *
 * Recibe el cliente Prisma como parámetro (raíz o transacción) y siempre un tenantId explícito: sirve igual con
 * sesión JWT que desde un script, y no depende de TenantPrismaService.
 */
export type ClienteB2bDb = Pick<
  Prisma.TransactionClient,
  'cliente' | 'clienteTelefono'
>;

export interface TelefonoB2bInput {
  telefono: string;
  principal?: boolean;
  nombreContacto?: string | null;
}

export interface CrearClienteB2bInput {
  tenantId: string;
  tenantSlug: string;
  /**
   * Slug del cliente, sin el prefijo del negocio (ej. "matriz"). Opcional: sin él, el código se genera solo a partir del
   * nombre comercial y, si ya existe, se le agrega -2, -3… (el usuario nunca lo escribe ni lo ve en el panel).
   */
  sufijo?: string;
  nombre: string;
  direccion: string;
  descuentoPorcentaje?: number | null;
  /** Obligatoria: sin ella (o inactiva en el negocio) el alta se rechaza con 400. */
  modalidadPago?: PedidoB2bModoCobro | null;
  /** Modalidades activas del negocio (Tenant.modalidadesCobroB2b, ya normalizadas): el helper valida contra ellas. */
  modalidadesActivas: readonly PedidoB2bModoCobro[];
  telefonos: TelefonoB2bInput[];
}

/** "Américas Sur" → "americas-sur": minúsculas, sin acentos, solo [a-z0-9-]. */
export function slugificar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Código de cliente: `{slug del negocio}-{slug del cliente}`. Lanza 400 si el sufijo queda vacío. */
export function construirCodigoCliente(
  tenantSlug: string,
  sufijo: string,
): string {
  const limpio = slugificar(sufijo);
  if (!limpio) {
    throw new BadRequestException(
      'El código del cliente no puede quedar vacío (usa letras o números)',
    );
  }
  return `${tenantSlug}-${limpio}`;
}

/**
 * Valida y normaliza los teléfonos de un cliente B2B: al menos 1, sin repetidos y exactamente 1 principal
 * (si ninguno viene marcado, el primero lo es; si vienen varios marcados, 400).
 */
export function normalizarTelefonosB2b(telefonos: TelefonoB2bInput[]) {
  if (telefonos.length === 0) {
    throw new BadRequestException(
      'El cliente necesita al menos un teléfono autorizado',
    );
  }
  const normalizados = telefonos.map((t) => ({
    telefono: normalizarTelefono(t.telefono),
    principal: !!t.principal,
    nombreContacto: t.nombreContacto?.trim() || null,
  }));
  if (normalizados.some((t) => t.telefono.length < 10)) {
    throw new BadRequestException('Cada teléfono debe tener 10 dígitos');
  }
  if (
    new Set(normalizados.map((t) => t.telefono)).size !== normalizados.length
  ) {
    throw new BadRequestException('Hay teléfonos repetidos en el cliente');
  }
  const marcados = normalizados.filter((t) => t.principal).length;
  if (marcados > 1) {
    throw new BadRequestException('Solo un teléfono puede ser el principal');
  }
  if (marcados === 0) {
    normalizados[0].principal = true;
  }
  return normalizados;
}

/**
 * Código del cliente nuevo. Con `sufijo` explícito (seeds, scripts) se respeta y 409 si ya existe; sin él se deriva del nombre
 * comercial y se busca el primero libre del negocio (`base`, `base-2`, `base-3`…).
 */
async function resolverCodigoNuevo(
  db: ClienteB2bDb,
  input: CrearClienteB2bInput,
): Promise<string> {
  const existe = async (codigo: string) =>
    !!(await db.cliente.findFirst({
      where: { tenantId: input.tenantId, codigo },
      select: { id: true },
    }));
  if (input.sufijo) {
    const codigo = construirCodigoCliente(input.tenantSlug, input.sufijo);
    if (await existe(codigo)) {
      throw new ConflictException(`Ya existe un cliente con el código ${codigo}`);
    }
    return codigo;
  }
  const base = slugificar(input.nombre) || 'cliente';
  for (let n = 1; n < 1000; n++) {
    const codigo = construirCodigoCliente(
      input.tenantSlug,
      n === 1 ? base : `${base}-${n}`,
    );
    if (!(await existe(codigo))) return codigo;
  }
  throw new ConflictException('No se pudo generar un código para el cliente');
}

/** Alta de un cliente B2B con sus teléfonos. 409 si el código ya existe en el negocio. */
export async function crearClienteB2b(
  db: ClienteB2bDb,
  input: CrearClienteB2bInput,
): Promise<Cliente> {
  // Primero la modalidad: sin ella (o inactiva) no se consume ni un código.
  const modalidadPago = validarModalidadCliente(
    input.modalidadPago,
    input.modalidadesActivas,
  );
  const codigo = await resolverCodigoNuevo(db, input);
  const telefonos = normalizarTelefonosB2b(input.telefonos);
  const nombre = input.nombre.trim();
  const direccion = input.direccion.trim();
  if (!nombre || !direccion) {
    throw new BadRequestException(
      'El nombre comercial y la dirección son obligatorios',
    );
  }
  const descuento = input.descuentoPorcentaje ?? null;
  if (descuento !== null && (descuento < 0 || descuento > 100)) {
    throw new BadRequestException('El descuento debe estar entre 0 y 100');
  }

  // Un B2B nunca tiene Cliente.telefono: sus números viven en ClienteTelefono. Los contadores nacen en 0 y
  // las fechas = fecha de alta, igual que cualquier Cliente sin pedidos contables (ver cliente-contadores.ts).
  const ahora = new Date();
  const cliente = await db.cliente.create({
    data: {
      tenantId: input.tenantId,
      canal: ClienteCanal.B2B,
      telefono: null,
      codigo,
      nombre,
      direccion,
      descuentoPorcentaje: descuento && descuento > 0 ? descuento : null,
      modalidadPago,
      primerPedidoAt: ahora,
      ultimoPedidoAt: ahora,
      totalPedidos: 0,
    },
  });
  // Escritura aparte (no nested create): ver la nota de TenantPrismaService sobre escrituras anidadas.
  await db.clienteTelefono.createMany({
    data: telefonos.map((t) => ({
      ...t,
      tenantId: input.tenantId,
      clienteId: cliente.id,
    })),
  });
  return cliente;
}

/**
 * Teléfono (10 dígitos) al que le llegan las notificaciones de un cliente: el propio en B2C, el principal en B2B.
 * null si no hay a quién mandar (un B2B siempre debería tener principal; el caller registra el error y omite).
 */
export async function telefonoDestino(
  db: Pick<Prisma.TransactionClient, 'clienteTelefono'>,
  cliente: Pick<Cliente, 'id' | 'canal' | 'telefono'>,
): Promise<string | null> {
  if (cliente.canal === ClienteCanal.B2B) {
    const principal = await db.clienteTelefono.findFirst({
      where: { clienteId: cliente.id, principal: true },
      select: { telefono: true },
    });
    return principal?.telefono ?? null;
  }
  return cliente.telefono;
}

/**
 * Para los seeds: alta por código o, si ya existe, actualiza sus datos y reemplaza sus teléfonos (idempotente).
 * Los pedidos del cliente no se tocan. El código nunca cambia.
 */
export async function sembrarClienteB2b(
  db: ClienteB2bDb,
  input: CrearClienteB2bInput,
): Promise<Cliente> {
  const codigo = construirCodigoCliente(input.tenantSlug, input.sufijo ?? '');
  const existente = await db.cliente.findFirst({
    where: { tenantId: input.tenantId, codigo },
  });
  if (!existente) return crearClienteB2b(db, input);

  // Un cliente que ya existe puede conservar su modalidad aunque se haya desactivado; elegir otra inactiva no.
  const modalidadPago = validarModalidadCliente(
    input.modalidadPago,
    input.modalidadesActivas,
    existente.modalidadPago,
  );

  const telefonos = normalizarTelefonosB2b(input.telefonos);
  const descuento = input.descuentoPorcentaje ?? null;
  const actualizado = await db.cliente.update({
    where: { id: existente.id },
    data: {
      nombre: input.nombre.trim(),
      direccion: input.direccion.trim(),
      descuentoPorcentaje: descuento && descuento > 0 ? descuento : null,
      modalidadPago,
      bajaAt: null,
    },
  });
  await db.clienteTelefono.deleteMany({ where: { clienteId: existente.id } });
  await db.clienteTelefono.createMany({
    data: telefonos.map((t) => ({
      ...t,
      tenantId: input.tenantId,
      clienteId: existente.id,
    })),
  });
  return actualizado;
}

/**
 * Campos de Cliente que solo existen en B2B. Las respuestas que exponen filas de Cliente B2C (directorio de
 * clientes del menudeo, Lealtad) los omiten para no cambiar su contrato; la API de clientes B2B (entrega 2c)
 * es la que los expone.
 */
export const OMITIR_CAMPOS_B2B = {
  codigo: true,
  direccion: true,
  descuentoPorcentaje: true,
  modalidadPago: true,
  bajaAt: true,
  favoritoB2b: true,
  ultimoAccesoAt: true,
  // Resumen semanal por correo del cliente B2B: lo expone solo la API /clientes-b2b.
  resumenSemanalActivo: true,
  resumenSemanalCorreo: true,
  resumenSemanalActivadoAt: true,
  entregaConfirmadaActivo: true,
} as const;

/**
 * Canal de los clientes de un negocio: un negocio de mayoreo solo trabaja con clientes B2B y uno de menudeo solo con B2C.
 * Se usa donde un conteo o filtro de clientes no debe mezclar canales (clientes activos, Top clientes, filtros de reglas).
 * Hotel usa el canal de menudeo (B2C), como siempre. Un tipo desconocido no recibe canal: se rechaza (403) en vez de caer en B2C.
 */
export function canalDeNegocio(
  tipoStorefront: TipoStorefront,
  negocio?: string,
): ClienteCanal {
  exigirTipo(tipoStorefront, TIPOS_COMERCIO, 'canal de clientes', { negocio });
  return tipoStorefront === TipoStorefront.RETAIL_B2B
    ? ClienteCanal.B2B
    : ClienteCanal.B2C;
}
