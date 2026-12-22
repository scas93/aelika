import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { fechaEnMexico } from '../common/horario';
import { exigirTelefonoGimnasio } from './telefono';
import { ReservacionesService } from './reservaciones.service';
import { liquidarDelSocio } from './liquidacion';
import { DatosSocioDto } from './dto/recepcion.dto';
import {
  PRISMA_UNIQUE,
  aCompraVista,
  aPaqueteActual,
  bloquearSocio,
  bloquearTelefono,
  estadoYResolucion,
  type NombresDeUsuario,
} from './recepcion-vista';
import { accionDeCobro, estadoDeCobro } from './pagos-panel';
import { aCobro } from './reembolsos-gimnasio.service';
import type { SocioGimnasioModel } from '../../generated/prisma/models/SocioGimnasio';

export const POR_PAGINA = 20;
export const MSG_TELEFONO_DUPLICADO =
  'Ese teléfono ya es de otro socio. Búscalo en la lista de socios.';

export const aSocio = (s: Pick<SocioGimnasioModel, 'id' | 'nombre' | 'telefono'>) => ({
  id: s.id,
  nombre: s.nombre,
  telefono: s.telefono,
});

@Injectable()
export class SociosService {
  private readonly logger = new Logger(SociosService.name);

  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly reservaciones: ReservacionesService,
  ) {}

  /** Lista con búsqueda por nombre o teléfono y paginación. El estado de cada socio se calcula en el momento. */
  async listar(q: string | undefined, pagina: number) {
    const db = this.tenantPrisma.client;
    const texto = (q ?? '').trim();
    const digitos = texto.replace(/\D/g, '');
    const where = texto
      ? {
          OR: [
            { nombre: { contains: texto, mode: 'insensitive' as const } },
            ...(digitos ? [{ telefono: { contains: digitos } }] : []),
          ],
        }
      : {};
    const total = await db.socioGimnasio.count({ where });
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    const actual = Math.min(Math.max(1, pagina), paginas);
    const filas = await db.socioGimnasio.findMany({
      where,
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
      skip: (actual - 1) * POR_PAGINA,
      take: POR_PAGINA,
    });
    const compras = filas.length
      ? await db.compraPaquete.findMany({
          where: { socioId: { in: filas.map((f) => f.id) }, estado: 'CONFIRMADA' },
        })
      : [];
    const ahora = new Date();
    // «Sin clases» solo si el saldo es 0 y no le quedan reservaciones por venir.
    const conReservas = new Set(
      filas.length
        ? (
            await db.reservacion.findMany({
              where: {
                socioId: { in: filas.map((f) => f.id) },
                estado: 'ACTIVA',
                clase: { inicio: { gt: ahora }, canceladaAt: null },
              },
              select: { socioId: true },
              distinct: ['socioId'],
            })
          ).map((r) => r.socioId)
        : [],
    );
    return {
      total,
      pagina: actual,
      porPagina: POR_PAGINA,
      paginas,
      socios: filas.map((s) => {
        const suyas = compras.filter((c) => c.socioId === s.id);
        const { res, estado } = estadoYResolucion(
          suyas,
          ahora,
          conReservas.has(s.id),
        );
        return { ...aSocio(s), estado, paquete: aPaqueteActual(res, suyas) };
      }),
    };
  }

  /** Detalle: paquete activo, paquete en cola e historial de compras. */
  async obtener(tenantId: string, id: string) {
    const db = this.tenantPrisma.client;
    // Si el gimnasio canceló una clase y quedó algo sin liquidar, se completa antes de mostrar al socio.
    const pendientes = await db.reservacion.count({
      where: {
        socioId: id,
        estado: 'ACTIVA',
        clase: { canceladaAt: { not: null } },
      },
    });
    if (pendientes > 0) {
      // Completar la liquidación es un bonus: si falla, la ficha se muestra igual y se reintenta en la
      // siguiente lectura o al reservar, cancelar, Deshacer o Anular.
      try {
        await db.$transaction(async (tx) => {
          await bloquearSocio(tx, tenantId, id);
          await liquidarDelSocio(tx, tenantId, id, new Date());
        });
      } catch (e) {
        this.logger.warn(
          `Liquidación pendiente no completada (socio ${id}): ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    const socio = await db.socioGimnasio.findFirst({ where: { id } });
    if (!socio) throw new NotFoundException('Socio no encontrado');
    const compras = await db.compraPaquete.findMany({
      where: { socioId: id },
      include: { intentoPago: true },
      orderBy: [{ confirmadaAt: 'desc' }, { id: 'desc' }],
    });
    const ids = [
      ...new Set(
        compras.flatMap((c) => [c.confirmadaPorId, c.cerradaPorId]).filter(
          (x): x is string => !!x,
        ),
      ),
    ];
    const usuarios = ids.length
      ? await db.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, nombre: true },
        })
      : [];
    const nombres: NombresDeUsuario = new Map(usuarios.map((u) => [u.id, u.nombre]));
    const ahora = new Date();
    const porVenir = await this.reservaciones.tienePorVenir(db, id, ahora);
    const { res, estado } = estadoYResolucion(compras, ahora, porVenir);
    const tenant = await db.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { horasCancelacionGimnasio: true },
    });
    const reservaciones = await this.reservaciones.delSocio(
      db,
      id,
      ahora,
      tenant.horasCancelacionGimnasio,
    );
    // Lo pagado con tarjeta lleva su pago: desde la ficha, «Reembolsar» usa la misma operación que Pagos.
    const vista = (c: (typeof compras)[number]) => ({
      ...aCompraVista(c, res, nombres),
      pago: c.intentoPago
        ? {
            id: c.intentoPago.id,
            estado: estadoDeCobro(aCobro(c.intentoPago)),
            accion: accionDeCobro(
              aCobro(c.intentoPago),
              c.estado === 'CONFIRMADA',
            ),
          }
        : null,
    });
    return {
      ...aSocio(socio),
      creadoEl: fechaEnMexico(socio.createdAt),
      estado,
      activa: res.activa ? vista(compras.find((c) => c.id === res.activa!.id)!) : null,
      enCola: res.enCola ? vista(compras.find((c) => c.id === res.enCola!.id)!) : null,
      compras: compras.map(vista),
      reservaciones,
    };
  }

  async crear(user: JwtPayload, dto: DatosSocioDto) {
    const telefono = exigirTelefonoGimnasio(dto.telefono);
    try {
      return await this.tenantPrisma.client.$transaction(async (tx) => {
        await bloquearTelefono(tx, user.tenantId, telefono);
        const existente = await tx.socioGimnasio.findFirst({
          where: { telefono },
          select: { id: true },
        });
        if (existente) throw duplicado(existente.id);
        // tenantId lo inyecta la extensión (ver TenantPrismaService).
        const creado = await tx.socioGimnasio.create({
          data: { nombre: dto.nombre, telefono, creadoPorId: user.sub } as never,
        });
        return aSocio(creado);
      });
    } catch (e) {
      if ((e as { code?: string }).code === PRISMA_UNIQUE) throw duplicado();
      throw e;
    }
  }

  /** Solo Gerente y Dueño. Mismo validador, sin teléfonos repetidos; guarda quién corrigió y qué había antes. */
  async corregir(user: JwtPayload, id: string, dto: DatosSocioDto) {
    const telefono = exigirTelefonoGimnasio(dto.telefono);
    try {
      return await this.tenantPrisma.client.$transaction(async (tx) => {
        await bloquearSocio(tx, user.tenantId, id);
        const actual = await tx.socioGimnasio.findFirst({ where: { id } });
        if (!actual) throw new NotFoundException('Socio no encontrado');
        if (actual.nombre === dto.nombre && actual.telefono === telefono)
          return aSocio(actual);
        if (telefono !== actual.telefono) {
          await bloquearTelefono(tx, user.tenantId, telefono);
          const otro = await tx.socioGimnasio.findFirst({
            where: { telefono, id: { not: id } },
            select: { id: true },
          });
          if (otro) throw duplicado(otro.id);
        }
        const nuevo = await tx.socioGimnasio.update({
          where: { id },
          data: {
            nombre: dto.nombre,
            telefono,
            // Teléfono nuevo: hay que verificarlo otra vez.
            ...(telefono !== actual.telefono
              ? { telefonoVerificadoAt: null }
              : {}),
          },
        });
        // Quien entró con el número anterior pierde el acceso a la tienda.
        if (telefono !== actual.telefono)
          await tx.sesionSocio.deleteMany({ where: { socioId: id } });
        await tx.socioCorreccion.create({
          data: {
            socioId: id,
            nombreAnterior: actual.nombre,
            telefonoAnterior: actual.telefono,
            nombreNuevo: nuevo.nombre,
            telefonoNuevo: nuevo.telefono,
            porId: user.sub,
          } as never,
        });
        return aSocio(nuevo);
      });
    } catch (e) {
      if ((e as { code?: string }).code === PRISMA_UNIQUE) throw duplicado();
      throw e;
    }
  }
}

/** 409 con el id del socio que ya tiene ese teléfono (la pantalla ofrece abrirlo). */
export function duplicado(socioId?: string) {
  return new ConflictException({
    statusCode: 409,
    message: MSG_TELEFONO_DUPLICADO,
    code: 'TELEFONO_DUPLICADO',
    socioId,
  });
}
