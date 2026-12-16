import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TipoStorefront } from '../../generated/prisma/enums';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import {
  TIPOS_COMERCIO,
  admiteTipo,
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

const TIPOS_DE_RUTA = 'tipos_de_ruta';

/**
 * Tipos que una ruta del panel admite ADEMÁS de menudeo, mayoreo y hotel. Sin este decorador, un tipo fuera de
 * `TIPOS_COMERCIO` (hoy, gimnasio) no puede usar la ruta: lo nuevo queda cerrado por omisión.
 */
export const AdmiteTipos = (...tipos: TipoStorefront[]) =>
  SetMetadata(TIPOS_DE_RUTA, tipos);

/**
 * Guard GLOBAL del panel: cubre todas las rutas con sesión, también las que no tienen guard de tipo propio. Un negocio de un
 * tipo conocido que no es de comercio solo entra a las rutas marcadas con `@AdmiteTipos`. A menudeo, mayoreo y hotel no les
 * cambia nada, y un tipo desconocido lo siguen resolviendo los guards de cada controlador. Corre entre el guard de JWT y el de
 * roles: sin sesión sigue dando 401.
 */
@Injectable()
export class TipoNegocioRutaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const destinos = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, destinos))
      return true;
    const user = context.switchToHttp().getRequest<Request>().user as
      JwtPayload | undefined;
    if (!user?.tenantId) return true;
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { tipoStorefront: true },
    });
    const tipo = tenant?.tipoStorefront;
    if (!esTipoSoportado(tipo) || admiteTipo(tipo, TIPOS_COMERCIO)) return true;
    const extra =
      this.reflector.getAllAndOverride<TipoStorefront[] | undefined>(
        TIPOS_DE_RUTA,
        destinos,
      ) ?? [];
    if (admiteTipo(tipo, extra)) return true;
    throw errorTipoNoSoportado();
  }
}

/**
 * Panel (con sesión): 403 con código estable si el negocio de la sesión no es de menudeo, mayoreo ni hotel. Entre esos tres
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
    if (tenant && !admiteTipo(tenant.tipoStorefront, TIPOS_COMERCIO)) {
      if (!esTipoSoportado(tenant.tipoStorefront))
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
 * Rutas públicas por slug: 404 con el mismo mensaje que un slug inexistente si el negocio no es de menudeo, mayoreo ni hotel
 * (no confirma que existe). Para rutas que hoy usan los tres tipos conocidos (p. ej. el alta pública de Lealtad); las exclusivas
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
    if (tenant && !admiteTipo(tenant.tipoStorefront, TIPOS_COMERCIO)) {
      if (!esTipoSoportado(tenant.tipoStorefront))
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
