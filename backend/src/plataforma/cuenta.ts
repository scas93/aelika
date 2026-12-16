import type { Prisma } from '../../generated/prisma/client';
import { EstadoCuenta, TipoStorefront } from '../../generated/prisma/enums';
import { TIPOS_SOPORTADOS, exigirTipo } from '../common/tipo-negocio';

/**
 * Plan, estado de cuenta y prueba gratis de cada negocio frente a Aelika (fase 1: solo se guardan; no hay cobro, aviso ni
 * pausa automáticos). Todo lo que decide estas cosas vive aquí, sin dependencias de Nest, para usarlo igual desde el registro,
 * la publicación, el panel (lectura) y la gestión del operador.
 */

export const PLATAFORMA_CONFIG_ID = 'global';
export const PRUEBA_DIAS_POR_DEFECTO = 15;
export const ACTOR_PLATAFORMA = 'PLATAFORMA';
export const ACTOR_SISTEMA = 'SISTEMA';
/** El Dueño del negocio (elige su plan en el alta). */
export const ACTOR_NEGOCIO = 'NEGOCIO';

export interface ConfigPlataforma {
  pruebaActiva: boolean;
  pruebaDias: number;
}

type DbConfig = Pick<Prisma.TransactionClient, 'plataformaConfig'>;
type DbBitacora = Pick<Prisma.TransactionClient, 'cuentaCambio'>;

/** Configuración global (una sola fila). Si falta (base recién truncada), se crea con sus valores por defecto. */
export function leerConfigPlataforma(db: DbConfig) {
  return db.plataformaConfig.upsert({
    where: { id: PLATAFORMA_CONFIG_ID },
    create: { id: PLATAFORMA_CONFIG_ID, pruebaActiva: true, pruebaDias: PRUEBA_DIAS_POR_DEFECTO },
    update: {},
  });
}

/**
 * Estado de cuenta con el que nace un negocio dado de alta por el registro: solo el menudeo B2C arranca «en prueba» (sin fecha).
 * Un tipo desconocido no recibe ninguno por default: se rechaza (400).
 */
export function estadoCuentaInicial(tipo: TipoStorefront): EstadoCuenta {
  exigirTipo(tipo, TIPOS_SOPORTADOS, 'estado inicial de la cuenta', {
    estado: 400,
  });
  return tipo === TipoStorefront.RETAIL_B2C ? EstadoCuenta.EN_PRUEBA : EstadoCuenta.ACTIVA;
}

/** Fin de la prueba: instante de publicación + N días calendario (24 h cada uno; México no tiene horario de verano). */
export function finDePrueba(publicadaAt: Date, dias: number): Date {
  return new Date(publicadaAt.getTime() + dias * 24 * 60 * 60 * 1000);
}

export interface CambioCuenta {
  entidad: 'NEGOCIO' | 'PLAN' | 'CONFIG';
  entidadId: string | null;
  negocioId: string | null;
  campo: string;
  anterior: string | null;
  nuevo: string | null;
  actor: string;
}

export const comoTexto = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
};

/** Una fila de bitácora por campo que de verdad cambió (valor anterior y nuevo); lo que no cambió no se registra. */
export function cambiosDe(
  base: Pick<CambioCuenta, 'entidad' | 'entidadId' | 'negocioId' | 'actor'>,
  campos: Array<[campo: string, anterior: unknown, nuevo: unknown]>,
): CambioCuenta[] {
  return campos
    .filter(([, anterior, nuevo]) => comoTexto(anterior) !== comoTexto(nuevo))
    .map(([campo, anterior, nuevo]) => ({ ...base, campo, anterior: comoTexto(anterior), nuevo: comoTexto(nuevo) }));
}

export async function registrarCambios(db: DbBitacora, cambios: CambioCuenta[]) {
  if (cambios.length > 0) await db.cuentaCambio.createMany({ data: cambios });
}

/**
 * Primera publicación de un negocio dado de alta por el registro: arranca la prueba. Solo actúa sobre menudeo B2C que sigue
 * «en prueba» sin fecha (el estado inicial del registro); cualquier otro negocio (existentes, B2B, hotel, o uno que el operador
 * ya movió de estado) no se toca. Con la prueba apagada a nivel plataforma pasa directo a ACTIVA y sin fecha. Si el negocio no
 * tiene plan se le asigna el plan por defecto; si no hay ninguno, queda sin plan (nunca falla ni queda en un estado inválido).
 * Corre dentro de la transacción de publicar, solo cuando esa petición fue la que publicó: publicar de nuevo no la repite.
 */
export async function iniciarCuentaAlPublicar(
  tx: Prisma.TransactionClient,
  tenantId: string,
  publicadaAt: Date,
): Promise<{ sinPlanPorDefecto: boolean }> {
  const t = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { tipoStorefront: true, estadoCuenta: true, pruebaTerminaAt: true, planId: true },
  });
  const cambios: CambioCuenta[] = [];
  const base = { entidad: 'NEGOCIO' as const, entidadId: tenantId, negocioId: tenantId, actor: ACTOR_SISTEMA };
  const data: Prisma.TenantUpdateInput | { planId?: string } = {};
  let sinPlanPorDefecto = false;

  if (t.tipoStorefront === TipoStorefront.RETAIL_B2C && t.estadoCuenta === EstadoCuenta.EN_PRUEBA && !t.pruebaTerminaAt) {
    const config = await leerConfigPlataforma(tx);
    if (config.pruebaActiva) {
      const fin = finDePrueba(publicadaAt, config.pruebaDias);
      Object.assign(data, { pruebaTerminaAt: fin });
      cambios.push(...cambiosDe(base, [['pruebaTerminaAt', null, fin]]));
    } else {
      Object.assign(data, { estadoCuenta: EstadoCuenta.ACTIVA });
      cambios.push(...cambiosDe(base, [['estadoCuenta', t.estadoCuenta, EstadoCuenta.ACTIVA]]));
    }
  }

  if (!t.planId) {
    const porDefecto = await tx.planAelika.findFirst({ where: { porDefecto: true, activo: true }, select: { id: true } });
    if (porDefecto) {
      Object.assign(data, { planId: porDefecto.id });
      cambios.push(...cambiosDe(base, [['planId', null, porDefecto.id]]));
    } else {
      sinPlanPorDefecto = true;
    }
  }

  if (Object.keys(data).length > 0) await tx.tenant.update({ where: { id: tenantId }, data: data as Prisma.TenantUpdateInput });
  await registrarCambios(tx, cambios);
  return { sinPlanPorDefecto };
}

export interface CuentaTenant {
  plan: { nombre: string; precioMensual: { toString(): string } } | null;
  estadoCuenta: EstadoCuenta;
  pruebaTerminaAt: Date | null;
}

/**
 * Lo que ve el negocio (solo lectura, los 3 roles). `pruebaActiva` y `pruebaDias` permiten calcular en el panel «si publicas
 * hoy, tu prueba termina el …» mientras la tienda está en borrador (pruebaTerminaAt viene null hasta publicar).
 */
export function presentarCuenta(t: CuentaTenant, config: ConfigPlataforma) {
  return {
    plan: t.plan ? { nombre: t.plan.nombre, precioMensual: t.plan.precioMensual.toString() } : null,
    estado: t.estadoCuenta,
    pruebaTerminaAt: t.pruebaTerminaAt,
    pruebaActiva: config.pruebaActiva,
    pruebaDias: config.pruebaDias,
  };
}

export const SELECT_CUENTA = {
  estadoCuenta: true,
  pruebaTerminaAt: true,
  plan: { select: { nombre: true, precioMensual: true } },
} as const;
