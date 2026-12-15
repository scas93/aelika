import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { TipoNegocioPanelGuard } from '../common/tipo-negocio.guard';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { GuardarVentaDto } from './dto/guardar-venta.dto';
import { TenantVentaService } from './tenant-venta.service';

// Paso 5 del alta. Solo el Admin; Ajustes usa sus propios endpoints (/tenant/negocio y /tenant/me).
@Roles(Role.DUENO)
@UseGuards(TipoNegocioPanelGuard)
@Controller('tenant/alta/venta')
export class TenantVentaController {
  constructor(private readonly venta: TenantVentaService) {}

  @Get()
  obtener(@CurrentUser() user: JwtPayload) {
    return this.venta.obtener(user.tenantId);
  }

  @Put()
  guardar(@CurrentUser() user: JwtPayload, @Body() dto: GuardarVentaDto) {
    return this.venta.guardar(user.tenantId, dto);
  }
}
