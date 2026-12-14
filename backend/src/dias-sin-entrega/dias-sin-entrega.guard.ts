import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { TipoStorefront } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtPayload } from '../common/types/jwt-payload.type';

/**
 * La lista de fechas la usan mayoreo («Días sin entrega») y menudeo («Días cerrados»). Hotel no: sus reservas vienen del PMS
 * y bloquear aquí no impediría reservar allá.
 */
@Injectable()
export class DiasSinEntregaGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest<Request>().user as
      JwtPayload | undefined;
    if (!user?.tenantId) return true; // sin sesión ya lo resolvió el guard de JWT
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { tipoStorefront: true },
    });
    if (tenant?.tipoStorefront === TipoStorefront.HOTEL) {
      throw new ForbiddenException(
        'Los días cerrados no están disponibles para este negocio',
      );
    }
    return true;
  }
}
