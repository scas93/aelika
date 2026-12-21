import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Tenant } from '../../../generated/prisma/client';
import { TipoStorefront } from '../../../generated/prisma/enums';
import { assertTiendaPublicada } from '../../common/tienda-estado';
import { PrismaService } from '../../prisma/prisma.service';

type ConGimnasio = Request & { gimnasio?: Tenant };

/**
 * Resuelve el negocio de la tienda pública por el slug. Solo un gimnasio publicado pasa: otro tipo responde como si el slug no
 * existiera y un gimnasio sin publicar, «todavía no está disponible».
 */
@Injectable()
export class TiendaGimnasioGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ConGimnasio>();
    const { slug } = req.params;
    const tenant =
      typeof slug === 'string'
        ? await this.prisma.tenant.findUnique({ where: { slug } })
        : null;
    if (!tenant || tenant.tipoStorefront !== TipoStorefront.GIMNASIO)
      throw new NotFoundException('Negocio no encontrado');
    assertTiendaPublicada(tenant);
    req.gimnasio = tenant;
    return true;
  }
}

export const Gimnasio = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<ConGimnasio>().gimnasio!,
);
