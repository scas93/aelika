import {
  CanActivate,
  ExecutionContext,
  Injectable,
  applyDecorators,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { TipoStorefront } from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { AdmiteTipos } from '../common/tipo-negocio.guard';
import { errorTipoNoSoportado } from '../common/tipo-negocio';
import type { JwtPayload } from '../common/types/jwt-payload.type';

/** Rutas exclusivas del gimnasio: menudeo, mayoreo y hotel reciben el mismo 403 que una ruta de otro tipo. */
@Injectable()
export class SoloGimnasioGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest<Request>().user as
      JwtPayload | undefined;
    if (!user?.tenantId) return false;
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { tipoStorefront: true },
    });
    if (tenant?.tipoStorefront !== TipoStorefront.GIMNASIO)
      throw errorTipoNoSoportado();
    return true;
  }
}

/** Abre un controlador al gimnasio (guard global) y se lo cierra a los demás tipos. Los roles van aparte con `@Roles`. */
export const RutaDeGimnasio = () =>
  applyDecorators(
    AdmiteTipos(TipoStorefront.GIMNASIO),
    UseGuards(SoloGimnasioGuard),
  );
