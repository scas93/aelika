import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';

// ---------------------------------------------------------------------------
// Limpieza de la base entre pruebas.
//
// Método por omisión (`truncate`): TRUNCATE ... CASCADE de todas las tablas antes de cada prueba. Es lo que garantiza
// que las pruebas de concurrencia sean estables (ver abajo), pero cuesta 0.5–1.4 s por prueba (crea y borra los
// archivos de ~55 tablas y sus índices), ~60 % del tiempo de la suite.
//
// Método opcional (`borrado`, CHAR_LIMPIEZA=borrado): la PRIMERA limpieza de cada suite es completa (TRUNCATE) y las
// siguientes hacen `DELETE FROM <tabla>` de TODAS las tablas en orden de dependencias (hijas antes que padres). Deja la
// suite en ~7 min en vez de ~18. El orden NO es una lista a mano: se calcula leyendo las claves foráneas de pg_catalog, así
// que una migración con una tabla o clave foránea nueva se incorpora sola; si no puede dejar la base vacía, la suite
// falla nombrando la tabla (ver `LimpiezaError`).
// PERO NO ES ESTABLE TODAVÍA: con él, 2 pruebas de concurrencia (b2c-reutilizacion-tarjeta «dos requests simultáneos
// sobre un candidato rechazado» y regla-ejecutar-ahora-reservas «dos ejecuciones simultáneas») fallan ~8 % de las veces
// (0 de 70 con TRUNCATE). Descartado como causa: pausa tras la limpieza, candado exclusivo previo, VACUUM, calentar el
// pool, fijar el horizonte de limpieza de Postgres y desactivar tareas de fondo. Sospecha sin confirmar: con el reloj
// congelado todas las filas comparten `createdAt` y consultas con `orderBy createdAt desc` sin desempate resuelven los
// empates por el orden físico/el plan, que cambia tras DELETE. Ver test/characterization/README.md.
//
// CHAR_LIMPIEZA=comparar → en cada prueba, desde el MISMO estado sucio, aplica cada método dentro de una transacción
//                          que se deshace, compara tabla por tabla y exige que ambos dejen todo vacío; luego limpia con
//                          `borrado`. Lento: solo para validar. CHAR_LIMPIEZA_LOG=<archivo> anota cada comparación.
// ---------------------------------------------------------------------------

export class LimpiezaError extends Error {}

type Modo = 'borrado' | 'truncate' | 'comparar';
function modoLimpieza(): Modo {
  const m = process.env.CHAR_LIMPIEZA ?? 'truncate';
  if (m !== 'borrado' && m !== 'truncate' && m !== 'comparar') {
    throw new LimpiezaError(`[limpieza] CHAR_LIMPIEZA="${m}" no es válido: usa borrado, truncate o comparar.`);
  }
  return m;
}

interface PlanLimpieza {
  /** Todas las tablas del esquema public (menos _prisma_migrations), hijas antes que padres. */
  orden: string[];
}

/** Estado por suite (Jest da un registro de módulos nuevo a cada archivo): el plan y si ya hubo limpieza completa. */
let plan: PlanLimpieza | null = null;
let hechaLaCompleta = false;

const q = (t: string) => `"${t.replace(/"/g, '""')}"`;

async function leerPlan(prisma: PrismaService): Promise<PlanLimpieza> {
  const tablas = (
    await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  ).map((f) => f.tablename);
  const fks = await prisma.$queryRaw<{ hija: string; padre: string }[]>`
    SELECT c.relname AS hija, p.relname AS padre
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_class p ON p.oid = k.confrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE k.contype = 'f' AND n.nspname = 'public'`;
  // Kahn: una tabla se borra cuando ya se borraron todas las que la referencian.
  const pendientesHijas = new Map<string, number>(tablas.map((t) => [t, 0]));
  const padresDe = new Map<string, string[]>();
  for (const { hija, padre } of fks) {
    if (hija === padre || !pendientesHijas.has(hija) || !pendientesHijas.has(padre)) continue; // autorreferencia: un solo DELETE la resuelve
    pendientesHijas.set(padre, (pendientesHijas.get(padre) ?? 0) + 1);
    padresDe.set(hija, [...(padresDe.get(hija) ?? []), padre]);
  }
  const orden: string[] = [];
  const cola = tablas.filter((t) => pendientesHijas.get(t) === 0);
  while (cola.length > 0) {
    const t = cola.shift() as string;
    orden.push(t);
    for (const padre of padresDe.get(t) ?? []) {
      const n = (pendientesHijas.get(padre) ?? 0) - 1;
      pendientesHijas.set(padre, n);
      if (n === 0) cola.push(padre);
    }
  }
  if (orden.length !== tablas.length) {
    const atoradas = tablas.filter((t) => !orden.includes(t));
    throw new LimpiezaError(
      `[limpieza] Las claves foráneas forman un ciclo entre: ${atoradas.join(', ')}. El borrado ordenado no puede ` +
        'resolverlo. Mientras se arregla el orden en test/characterization/db.ts, corre con CHAR_LIMPIEZA=truncate.',
    );
  }
  return { orden };
}

type Ejecutor = Pick<PrismaService, '$executeRawUnsafe' | '$queryRawUnsafe'>;

/** DELETE de todas las tablas en orden, en un solo viaje a la base; si una falla, el error nombra la tabla. */
async function borrarEnOrden(db: Ejecutor, orden: string[]) {
  const lista = orden.map((t) => `'${t.replace(/'/g, "''")}'`).join(', ');
  await db.$executeRawUnsafe(`
    DO $limpieza$
    DECLARE t text;
    BEGIN
      FOREACH t IN ARRAY ARRAY[${lista}] LOOP
        BEGIN
          EXECUTE format('DELETE FROM %I', t);
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION '[limpieza] El borrado ordenado falló en la tabla "%": %. Si una migración nueva agregó una tabla o una clave foránea, revisa test/characterization/db.ts (el orden sale de pg_catalog; con CHAR_LIMPIEZA=truncate se usa el método anterior).', t, SQLERRM USING ERRCODE = SQLSTATE;
        END;
      END LOOP;
    END
    $limpieza$`);
}

async function truncarTodo(db: Ejecutor, orden: string[]) {
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${orden.map(q).join(', ')} RESTART IDENTITY CASCADE`);
}

/** Filas por tabla (solo las que tienen). */
async function contarFilas(db: Ejecutor, orden: string[]): Promise<Record<string, number>> {
  const sql = orden.map((t) => `SELECT '${t.replace(/'/g, "''")}' AS t, count(*)::int AS n FROM ${q(t)}`).join(' UNION ALL ');
  const filas = (await db.$queryRawUnsafe(sql)) as { t: string; n: number }[];
  return Object.fromEntries(filas.filter((f) => f.n > 0).map((f) => [f.t, f.n]));
}

async function exigirVacia(db: Ejecutor, orden: string[], metodo: string) {
  const sobrantes = await contarFilas(db, orden);
  const nombres = Object.keys(sobrantes);
  if (nombres.length > 0) {
    throw new LimpiezaError(
      `[limpieza] Tras ${metodo} quedaron filas en: ${nombres.map((t) => `${t} (${sobrantes[t]})`).join(', ')}. ` +
        'Si es una tabla nueva, revisa test/characterization/db.ts; con CHAR_LIMPIEZA=truncate se usa el método anterior.',
    );
  }
}

class Deshacer extends Error {
  constructor(public readonly previas: Record<string, number>, public readonly despues: Record<string, number>) {
    super('deshacer');
  }
}

/** Aplica `metodo` dentro de una transacción que SIEMPRE se deshace y devuelve el estado que habría dejado. */
async function probarYDeshacer(
  prisma: PrismaService,
  orden: string[],
  metodo: (db: Ejecutor) => Promise<void>,
): Promise<{ previas: Record<string, number>; despues: Record<string, number> }> {
  try {
    await prisma.$transaction(
      async (tx) => {
        const previas = await contarFilas(tx, orden);
        await metodo(tx);
        throw new Deshacer(previas, await contarFilas(tx, orden));
      },
      { timeout: 60000 },
    );
  } catch (e) {
    if (e instanceof Deshacer) return { previas: e.previas, despues: e.despues };
    throw e;
  }
  throw new LimpiezaError('[limpieza] inalcanzable');
}

async function comparar(prisma: PrismaService, orden: string[]) {
  const a = await probarYDeshacer(prisma, orden, (db) => borrarEnOrden(db, orden));
  const b = await probarYDeshacer(prisma, orden, (db) => truncarTodo(db, orden));
  const distintas = orden.filter((t) => (a.despues[t] ?? 0) !== (b.despues[t] ?? 0));
  if (distintas.length > 0) {
    throw new LimpiezaError(
      `[limpieza] Los dos métodos no dejan el mismo estado. ${distintas
        .map((t) => `${t}: borrado=${a.despues[t] ?? 0}, truncate=${b.despues[t] ?? 0}`)
        .join('; ')}`,
    );
  }
  const noVacias = Object.keys(a.despues);
  if (noVacias.length > 0) {
    throw new LimpiezaError(`[limpieza] Ningún método dejó la base vacía: ${noVacias.join(', ')}.`);
  }
  if (process.env.CHAR_LIMPIEZA_LOG) {
    require('node:fs').appendFileSync(
      process.env.CHAR_LIMPIEZA_LOG,
      JSON.stringify({
        suite: (expect.getState().testPath ?? '').split('/').pop(),
        tablasComparadas: orden.length,
        tablasConFilasPrevias: Object.keys(a.previas).length,
        filasPrevias: Object.values(a.previas).reduce((x, y) => x + y, 0),
        iguales: true,
      }) + '\n',
    );
  }
}

/** Estado limpio y conocido: vacía todas las tablas salvo _prisma_migrations. */
export async function truncateAll(prisma: PrismaService) {
  const modo = modoLimpieza();
  plan = plan ?? (await leerPlan(prisma));
  const { orden } = plan;
  if (orden.length === 0) return;
  const completa = !hechaLaCompleta;
  hechaLaCompleta = true;
  if (modo === 'comparar' && !completa) await comparar(prisma, orden);
  // Al arrancar la app, tareas en segundo plano pueden cruzarse con este borrado (deadlock de Postgres, 40P01): se reintenta.
  for (let intento = 1; ; intento++) {
    try {
      if (modo === 'truncate' || completa) await truncarTodo(prisma, orden);
      else {
        await borrarEnOrden(prisma, orden);
        await exigirVacia(prisma, orden, 'el borrado ordenado');
      }
      return;
    } catch (error) {
      if (intento >= 3 || !String(error).includes('40P01')) throw error;
    }
  }
}

const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'] as const;

export function horarioAbierto(apertura = '08:00', cierre = '22:00') {
  return Object.fromEntries(DIAS.map((d) => [d, { abierto: true, apertura, cierre }]));
}

export interface BaseSeed {
  tenant: { id: string; slug: string };
  dueno: { id: string; email: string };
  gerente: { id: string; email: string };
  operador: { id: string; email: string };
  categoria: { id: string };
  productoA: { id: string; nombre: string; precio: string };
  productoB: { id: string; nombre: string; precio: string };
}

/**
 * ÚNICO punto de inserción directa (datos base: tenant, usuarios, catálogo).
 * Los pedidos siempre se crean por el POST de checkout. Si el refactor
 * cambia la forma de las tablas, este helper es lo que se ajusta.
 */
export async function seedBase(
  prisma: PrismaService,
  opts: {
    slug?: string;
    horario?: unknown;
    facturacionModo?: 'OBLIGATORIO' | 'OPCIONAL' | 'DESACTIVADO';
    /** RETAIL_B2B además configura el módulo B2B con un mínimo BAJO (10 piezas, no el default 100). */
    tipoStorefront?: 'RETAIL_B2C' | 'RETAIL_B2B' | 'HOTEL';
    b2b?: ConfigB2b;
  } = {},
): Promise<BaseSeed> {
  const slug = opts.slug ?? 'cafe-test';
  const tenant = await prisma.tenant.create({
    data: {
      slug,
      nombre: `Negocio ${slug}`,
      botApiKey: `key-${slug}`,
      horarioAtencion: (opts.horario ?? horarioAbierto()) as Prisma.InputJsonValue,
      facturacionModo: opts.facturacionModo ?? 'DESACTIVADO',
      tipoStorefront: opts.tipoStorefront ?? 'RETAIL_B2C',
      ...(opts.tipoStorefront === 'RETAIL_B2B' || opts.b2b ? datosConfigB2b({ modoCobro: 'AL_FINAL', minimoPiezas: 10, ...opts.b2b }) : {}),
    },
  });
  const mkUser = (rol: 'DUENO' | 'GERENTE' | 'OPERADOR') =>
    prisma.user.create({
      data: {
        tenantId: tenant.id,
        nombre: `${rol} Test`,
        email: `${rol.toLowerCase()}@${slug}.test`,
        passwordHash: 'no-se-usa-en-tests',
        rol,
      },
    });
  const [dueno, gerente, operador] = await Promise.all([mkUser('DUENO'), mkUser('GERENTE'), mkUser('OPERADOR')]);
  const categoria = await prisma.category.create({ data: { tenantId: tenant.id, nombre: 'Bebidas' } });
  const productoA = await prisma.product.create({
    data: { tenantId: tenant.id, categoryId: categoria.id, nombre: 'Café americano', precio: '45.00' },
  });
  const productoB = await prisma.product.create({
    data: { tenantId: tenant.id, categoryId: categoria.id, nombre: 'Concha', precio: '30.50' },
  });
  return {
    tenant: { id: tenant.id, slug },
    dueno: { id: dueno.id, email: dueno.email },
    gerente: { id: gerente.id, email: gerente.email },
    operador: { id: operador.id, email: operador.email },
    categoria: { id: categoria.id },
    productoA: { id: productoA.id, nombre: productoA.nombre, precio: '45.00' },
    productoB: { id: productoB.id, nombre: productoB.nombre, precio: '30.50' },
  };
}

// ---------------------------------------------------------------------------
// Datos base adicionales (catálogo/config). También inserción directa: no son
// pedidos. Ajustar aquí si el refactor cambia la forma de estas tablas.
// ---------------------------------------------------------------------------

export async function seedPuntoEnvio(
  prisma: PrismaService,
  tenantId: string,
  opts: { nombre?: string; direccion?: string; pedidoMinimo?: string | null; activo?: boolean } = {},
) {
  return prisma.puntoEnvio.create({
    data: {
      tenantId,
      nombre: opts.nombre ?? 'Zona Centro',
      direccion: opts.direccion ?? 'Av. Reforma 100, Centro',
      pedidoMinimo: opts.pedidoMinimo === undefined ? null : opts.pedidoMinimo,
      activo: opts.activo ?? true,
    },
  });
}

/** Grupo de modificadores con opciones, asignado a un producto. */
export async function seedModificadores(
  prisma: PrismaService,
  tenantId: string,
  productId: string,
  opts: {
    nombre?: string;
    tipoSeleccion?: 'UNICA' | 'MULTIPLE';
    obligatorio?: boolean;
    orden?: number;
    opciones: { nombre: string; precioAdicional: string }[];
  },
) {
  const grupo = await prisma.modifierGroup.create({
    data: {
      tenantId,
      nombre: opts.nombre ?? 'Tamaño',
      tipoSeleccion: opts.tipoSeleccion ?? 'UNICA',
      obligatorio: opts.obligatorio ?? false,
    },
  });
  const opciones = [];
  for (const o of opts.opciones) {
    opciones.push(
      await prisma.modifierOption.create({
        data: { tenantId, modifierGroupId: grupo.id, nombre: o.nombre, precioAdicional: o.precioAdicional },
      }),
    );
  }
  await prisma.productModifierGroup.create({
    data: { productId, modifierGroupId: grupo.id, orden: opts.orden ?? 0 },
  });
  return { grupo, opciones };
}

export async function seedPromocion(
  prisma: PrismaService,
  tenantId: string,
  tipo: 'COMBO' | 'DESCUENTO_PRODUCTO',
  config: Prisma.InputJsonValue,
) {
  return prisma.promotion.create({ data: { tenantId, tipo, config } });
}

/** Marca el tenant como con Stripe Connect activo (habilita TARJETA). */
export async function conectarStripe(prisma: PrismaService, tenantId: string, chargesEnabled = true) {
  await prisma.tenant.update({
    where: { id: tenantId },
    data: { stripeAccountId: `acct_char_${tenantId.slice(0, 8)}`, stripeChargesEnabled: chargesEnabled },
  });
}

// ---------------------------------------------------------------------------
// Módulo B2B (PedidoB2b). Configuración del tenant y catálogo de códigos.
// ---------------------------------------------------------------------------

export interface ConfigB2b {
  /** Atajo: deja activa SOLO esta modalidad en el negocio (equivale a `modalidadesActivas: [modoCobro]`). */
  modoCobro?: 'AL_INICIO' | 'AL_FINAL';
  /** Modalidades de cobro activas del negocio (Ajustes → Pagos). Gana sobre `modoCobro` si vienen las dos. */
  modalidadesActivas?: ('AL_INICIO' | 'AL_FINAL')[];
  /** Mínimo de piezas para confirmar. El default de la BD es 100: aquí los tests lo fijan explícito. */
  minimoPiezas?: number;
  /** null = sin ventana de recepción (siempre abierto). */
  ventana?: {
    aperturaDia: string;
    aperturaHora: string;
    cierreDia: string;
    cierreHora: string;
  } | null;
}

function datosConfigB2b(c: ConfigB2b): Prisma.TenantUncheckedUpdateInput {
  return {
    ...(c.modoCobro ? { pedidoB2bModoCobro: c.modoCobro } : {}),
    ...(c.modalidadesActivas || c.modoCobro
      ? { modalidadesCobroB2b: c.modalidadesActivas ?? [c.modoCobro as string] }
      : {}),
    ...(c.minimoPiezas !== undefined ? { pedidoB2bMinimoPiezas: c.minimoPiezas } : {}),
    ...(c.ventana === null
      ? {
          pedidoB2bVentanaAperturaDia: null,
          pedidoB2bVentanaAperturaHora: null,
          pedidoB2bVentanaCierreDia: null,
          pedidoB2bVentanaCierreHora: null,
        }
      : c.ventana
        ? {
            pedidoB2bVentanaAperturaDia: c.ventana.aperturaDia as any,
            pedidoB2bVentanaAperturaHora: c.ventana.aperturaHora,
            pedidoB2bVentanaCierreDia: c.ventana.cierreDia as any,
            pedidoB2bVentanaCierreHora: c.ventana.cierreHora,
          }
        : {}),
  };
}

/** Cambia la configuración B2B de un tenant a media prueba (p. ej. pasar a AL_INICIO). */
export async function configurarB2b(prisma: PrismaService, tenantId: string, c: ConfigB2b) {
  await prisma.tenant.update({ where: { id: tenantId }, data: datosConfigB2b(c) as any });
}

export async function seedCodigoDescuento(
  prisma: PrismaService,
  tenantId: string,
  opts: { codigo?: string; porcentaje?: string; activo?: boolean; usosMaximos?: number | null; fechaLimite?: string | null } = {},
) {
  return prisma.pedidoB2bCodigoDescuento.create({
    data: {
      tenantId,
      codigo: opts.codigo ?? 'PROMO10',
      descuentoPorcentaje: opts.porcentaje ?? '10.00',
      activo: opts.activo ?? true,
      usosMaximos: opts.usosMaximos ?? null,
      fechaLimite: opts.fechaLimite ? new Date(`${opts.fechaLimite}T00:00:00.000Z`) : null,
    },
  });
}
