import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import {
  errorTipoNoSoportado,
  esTipoSoportado,
  reportarTipoNoSoportado,
} from './tipo-negocio';
import type { JwtPayload } from './types/jwt-payload.type';

/** «GET /orders»: método y ruta de la petición, sin parámetros reales (no lleva datos de nadie). */
function rutaDe(peticion: Request): string {
  const ruta = (peticion.route as { path?: string } | undefined)?.path;
  return `${peticion.method} ${ruta ?? ''}`.trim();
}

/**
 * Panel (con sesión): 403 con código estable si el negocio de la sesión es de un tipo desconocido. Entre los tipos conocidos
 * no cambia nada: quién usa cada endpoint lo siguen decidiendo `@Roles` y los guards propios de cada controlador. Corre después
 * de los guards globales (JWT + roles): sin sesión sigue dando 401 y un rol sin permiso 403 por su propia razón.
 */
@Injectable()
export class TipoNegocioPanelGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const peticion = context.switchToHttp().getRequest<Request>();
    const user = peticion.user as JwtPayload | undefined;
    if (!user?.tenantId) return true; // sin sesión ya lo resolvió el guard de JWT
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { slug: true, tipoStorefront: true },
    });
    if (tenant && !esTipoSoportado(tenant.tipoStorefront)) {
      reportarTipoNoSoportado(
        `panel ${rutaDe(peticion)}`,
        tenant.slug,
        tenant.tipoStorefront,
      );
      throw errorTipoNoSoportado();
    }
    return true;
  }
}

/**
 * Rutas públicas por slug: 404 con el mismo mensaje que un slug inexistente si el negocio es de un tipo desconocido (no
 * confirma que existe). Para rutas que hoy usan los tres tipos conocidos (p. ej. el alta pública de Lealtad); las exclusivas
 * de un tipo ya tienen su guard.
 */
@Injectable()
export class TipoNegocioPublicGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const peticion = context.switchToHttp().getRequest<Request>();
    const slug = peticion.params?.slug;
    if (typeof slug !== 'string') return true;
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug },
      select: { tipoStorefront: true },
    });
    // Slug inexistente: lo resuelve el servicio con su 404 de siempre.
    if (tenant && !esTipoSoportado(tenant.tipoStorefront)) {
      reportarTipoNoSoportado(
        `público ${rutaDe(peticion)}`,
        slug,
        tenant.tipoStorefront,
      );
      throw new NotFoundException('Negocio no encontrado');
    }
    return true;
  }
}
