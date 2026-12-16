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
import {
  admiteTipo,
  esTipoSoportado,
  reportarTipoNoSoportado,
} from '../common/tipo-negocio';

const TIPOS_CON_DIAS: readonly TipoStorefront[] = [
  TipoStorefront.RETAIL_B2C,
  TipoStorefront.RETAIL_B2B,
];

/**
 * La lista de fechas la usan mayoreo («Días sin entrega») y menudeo («Días cerrados»). Hotel no: sus reservas vienen del PMS
 * y bloquear aquí no impediría reservar allá. Gimnasio tampoco. Un negocio de tipo desconocido tampoco (se reporta al monitoreo).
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
      select: { slug: true, tipoStorefront: true },
    });
    if (tenant && !esTipoSoportado(tenant.tipoStorefront)) {
      reportarTipoNoSoportado(
        'días cerrados / sin entrega',
        tenant.slug,
        tenant.tipoStorefront,
      );
      throw new ForbiddenException(
        'Los días cerrados no están disponibles para este negocio',
      );
    }
    if (tenant && !admiteTipo(tenant.tipoStorefront, TIPOS_CON_DIAS)) {
      throw new ForbiddenException(
        'Los días cerrados no están disponibles para este negocio',
      );
    }
    return true;
  }
}
