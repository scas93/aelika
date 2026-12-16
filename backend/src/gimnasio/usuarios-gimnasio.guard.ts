import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { Role, TipoStorefront } from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtPayload } from '../common/types/jwt-payload.type';

/**
 * Reglas de /users que solo aplican a un gimnasio: únicamente el Dueño administra usuarios (el Gerente no) y hay un solo
 * Dueño (no se crea ni se asciende a nadie a ese rol). A menudeo, mayoreo y hotel no les cambia nada.
 */
@Injectable()
export class UsuariosGimnasioGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const peticion = context.switchToHttp().getRequest<Request>();
    const user = peticion.user as JwtPayload | undefined;
    if (!user?.tenantId) return true;
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { tipoStorefront: true },
    });
    if (tenant?.tipoStorefront !== TipoStorefront.GIMNASIO) return true;
    if (user.rol !== Role.DUENO)
      throw new ForbiddenException('Solo el Dueño administra los usuarios.');
    if ((peticion.body as { rol?: unknown } | undefined)?.rol === Role.DUENO) {
      throw new ForbiddenException(
        'Un gimnasio tiene un solo Dueño: elige Operador o Gerente.',
      );
    }
    return true;
  }
}
