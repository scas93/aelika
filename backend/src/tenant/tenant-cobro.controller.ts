import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { TipoNegocioPanelGuard } from '../common/tipo-negocio.guard';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { GuardarCobroDto } from './dto/guardar-cobro.dto';
import { TenantCobroService } from './tenant-cobro.service';

// Paso 6 del alta. Solo el Admin; la conexión con Stripe usa /tenant/me/stripe-*.
@Roles(Role.DUENO)
@UseGuards(TipoNegocioPanelGuard)
@Controller('tenant/alta/cobro')
export class TenantCobroController {
  constructor(private readonly cobro: TenantCobroService) {}

  @Get()
  obtener(@CurrentUser() user: JwtPayload) {
    return this.cobro.obtener(user.tenantId);
  }

  @Put()
  guardar(@CurrentUser() user: JwtPayload, @Body() dto: GuardarCobroDto) {
    return this.cobro.guardar(user.tenantId, dto);
  }
}
