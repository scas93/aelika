import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { ACTOR_PLATAFORMA, cambiosDe, leerConfigPlataforma, registrarCambios, SELECT_CUENTA } from './cuenta';
import { ActualizarConfigPlataformaDto, ActualizarCuentaNegocioDto, ActualizarPlanDto, CrearPlanDto } from './dto/plataforma.dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SELECT_NEGOCIO = {
  id: true,
  slug: true,
  nombre: true,
  tipoStorefront: true,
  estadoTienda: true,
  publicadaAt: true,
  planId: true,
  ...SELECT_CUENTA,
} as const;

/**
 * Gestión de la plataforma por su operador (Santiago), detrás de PlatformAdminGuard. Usa PrismaService crudo (nunca
 * TenantPrismaService): opera sobre cualquier negocio. Cada cambio de plan, estado, fecha de prueba, catálogo de planes y
 * configuración queda en `cuenta_cambios` (campo, valor anterior y nuevo, actor y fecha), dentro de la misma transacción.
 */
@Injectable()
export class PlataformaService {
  constructor(private readonly prisma: PrismaService) {}

  // ----- Negocios ---------------------------------------------------------------------------------------------------------

  listarNegocios(query?: string) {
    const q = query?.trim();
    return this.prisma.tenant.findMany({
      where: q ? { OR: [{ slug: { contains: q, mode: 'insensitive' } }, { nombre: { contains: q, mode: 'insensitive' } }] } : undefined,
      select: SELECT_NEGOCIO,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async obtenerNegocio(idOSlug: string) {
    const t = await this.prisma.tenant.findFirst({
      where: UUID.test(idOSlug) ? { id: idOSlug } : { slug: idOSlug },
      select: SELECT_NEGOCIO,
    });
    if (!t) throw new NotFoundException('Negocio no encontrado');
    return t;
  }

  async actualizarCuentaNegocio(idOSlug: string, dto: ActualizarCuentaNegocioDto) {
    const actual = await this.obtenerNegocio(idOSlug);
    if (dto.planId !== undefined) {
      const plan = await this.prisma.planAelika.findUnique({ where: { id: dto.planId } });
      if (!plan) throw new NotFoundException('Plan no encontrado');
      if (!plan.activo) throw new ConflictException('Ese plan está inactivo: actívalo o elige otro');
    }
    const fin = dto.pruebaTerminaAt === undefined ? undefined : dto.pruebaTerminaAt === null ? null : new Date(dto.pruebaTerminaAt);
    if (fin instanceof Date && Number.isNaN(fin.getTime())) throw new BadRequestException('pruebaTerminaAt no es una fecha válida');

    return this.prisma.$transaction(async (tx) => {
      const nuevo = await tx.tenant.update({
        where: { id: actual.id },
        data: { planId: dto.planId, estadoCuenta: dto.estadoCuenta, pruebaTerminaAt: fin },
        select: SELECT_NEGOCIO,
      });
      await registrarCambios(
        tx,
        cambiosDe({ entidad: 'NEGOCIO', entidadId: actual.id, negocioId: actual.id, actor: ACTOR_PLATAFORMA }, [
          ['planId', actual.planId, nuevo.planId],
          ['estadoCuenta', actual.estadoCuenta, nuevo.estadoCuenta],
          ['pruebaTerminaAt', actual.pruebaTerminaAt, nuevo.pruebaTerminaAt],
        ]),
      );
      return nuevo;
    });
  }

  /**
   * Publicar la tienda de un gimnasio (la de los demás la publica su Dueño desde el panel). A propósito no llama a
   * `iniciarCuentaAlPublicar`: la prueba gratis se arranca aparte, cuando el operador lo decida. Repetirlo no cambia nada.
   */
  async publicarGimnasio(idOSlug: string) {
    const actual = await this.obtenerNegocio(idOSlug);
    if (actual.tipoStorefront !== 'GIMNASIO')
      throw new ConflictException('Por aquí solo se publican gimnasios');
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.tenant.updateMany({
        where: { id: actual.id, estadoTienda: 'BORRADOR' },
        data: { estadoTienda: 'PUBLICADA', publicadaAt: new Date() },
      });
      if (count === 1)
        await registrarCambios(
          tx,
          cambiosDe(
            {
              entidad: 'NEGOCIO',
              entidadId: actual.id,
              negocioId: actual.id,
              actor: ACTOR_PLATAFORMA,
            },
            [['estadoTienda', actual.estadoTienda, 'PUBLICADA']],
          ),
        );
      return tx.tenant.findUniqueOrThrow({
        where: { id: actual.id },
        select: SELECT_NEGOCIO,
      });
    });
  }

  // ----- Catálogo de planes -----------------------------------------------------------------------------------------------

  listarPlanes() {
    return this.prisma.planAelika.findMany({ orderBy: [{ porDefecto: 'desc' }, { createdAt: 'asc' }] });
  }

  async crearPlan(dto: CrearPlanDto) {
    const activo = dto.activo ?? true;
    if (dto.porDefecto && !activo) throw new BadRequestException('El plan por defecto debe estar activo');
    return this.prisma.$transaction(async (tx) => {
      if (dto.porDefecto) await this.quitarPorDefecto(tx, null);
      const plan = await tx.planAelika.create({
        data: { nombre: dto.nombre.trim(), precioMensual: dto.precioMensual, activo, porDefecto: dto.porDefecto ?? false },
      });
      await registrarCambios(
        tx,
        cambiosDe({ entidad: 'PLAN', entidadId: plan.id, negocioId: null, actor: ACTOR_PLATAFORMA }, [
          ['creado', null, `${plan.nombre} · ${plan.precioMensual.toFixed(2)} · activo=${plan.activo} · porDefecto=${plan.porDefecto}`],
        ]),
      );
      return plan;
    });
  }

  async actualizarPlan(id: string, dto: ActualizarPlanDto) {
    const actual = await this.prisma.planAelika.findUnique({ where: { id } });
    if (!actual) throw new NotFoundException('Plan no encontrado');
    // Siempre debe haber exactamente un plan por defecto, y activo: se cambia marcando OTRO plan, nunca quitándolo.
    if (actual.porDefecto && dto.porDefecto === false) throw new ConflictException('Marca otro plan como el predeterminado en lugar de quitar este');
    if (actual.porDefecto && dto.activo === false) throw new ConflictException('El plan por defecto no se puede desactivar: marca otro como predeterminado primero');
    if (dto.porDefecto && (dto.activo ?? actual.activo) === false) throw new BadRequestException('El plan por defecto debe estar activo');

    return this.prisma.$transaction(async (tx) => {
      if (dto.porDefecto && !actual.porDefecto) await this.quitarPorDefecto(tx, id);
      const nuevo = await tx.planAelika.update({
        where: { id },
        data: { nombre: dto.nombre?.trim(), precioMensual: dto.precioMensual, activo: dto.activo, porDefecto: dto.porDefecto },
      });
      await registrarCambios(
        tx,
        cambiosDe({ entidad: 'PLAN', entidadId: id, negocioId: null, actor: ACTOR_PLATAFORMA }, [
          ['nombre', actual.nombre, nuevo.nombre],
          ['precioMensual', actual.precioMensual.toFixed(2), nuevo.precioMensual.toFixed(2)],
          ['activo', actual.activo, nuevo.activo],
          ['porDefecto', actual.porDefecto, nuevo.porDefecto],
        ]),
      );
      return nuevo;
    });
  }

  /** Desmarca el plan por defecto vigente (dejando constancia) antes de marcar otro, para respetar el índice único parcial. */
  private async quitarPorDefecto(tx: Prisma.TransactionClient, excepto: string | null) {
    const vigentes = await tx.planAelika.findMany({ where: { porDefecto: true, ...(excepto ? { id: { not: excepto } } : {}) } });
    for (const v of vigentes) {
      await tx.planAelika.update({ where: { id: v.id }, data: { porDefecto: false } });
      await registrarCambios(
        tx,
        cambiosDe({ entidad: 'PLAN', entidadId: v.id, negocioId: null, actor: ACTOR_PLATAFORMA }, [['porDefecto', true, false]]),
      );
    }
  }

  // ----- Configuración global (interruptor de la prueba) --------------------------------------------------------------------

  obtenerConfig() {
    return leerConfigPlataforma(this.prisma);
  }

  actualizarConfig(dto: ActualizarConfigPlataformaDto) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await leerConfigPlataforma(tx);
      const nuevo = await tx.plataformaConfig.update({
        where: { id: actual.id },
        data: { pruebaActiva: dto.pruebaActiva, pruebaDias: dto.pruebaDias },
      });
      await registrarCambios(
        tx,
        cambiosDe({ entidad: 'CONFIG', entidadId: actual.id, negocioId: null, actor: ACTOR_PLATAFORMA }, [
          ['pruebaActiva', actual.pruebaActiva, nuevo.pruebaActiva],
          ['pruebaDias', actual.pruebaDias, nuevo.pruebaDias],
        ]),
      );
      return nuevo;
    });
  }

  // ----- Bitácora ---------------------------------------------------------------------------------------------------------

  async bitacora(filtros: { negocio?: string; limite?: number }) {
    let negocioId: string | undefined;
    if (filtros.negocio) negocioId = (await this.obtenerNegocio(filtros.negocio)).id;
    return this.prisma.cuentaCambio.findMany({
      where: negocioId ? { negocioId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(filtros.limite ?? 100, 1), 500),
    });
  }
}
