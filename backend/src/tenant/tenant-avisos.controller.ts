import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { TipoNegocioPanelGuard } from '../common/tipo-negocio.guard';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { GuardarAvisosDto } from '../notificaciones/dto/guardar-avisos.dto';
import { TenantAvisosService } from './tenant-avisos.service';

// Paso 7 del alta. Solo el Admin; la conexión con Telegram usa /notificaciones/telegram/conectar.
@Roles(Role.DUENO)
@UseGuards(TipoNegocioPanelGuard)
@Controller('tenant/alta/avisos')
export class TenantAvisosController {
  constructor(private readonly avisos: TenantAvisosService) {}

  @Get()
  obtener(@CurrentUser() user: JwtPayload) {
    return this.avisos.obtener(user.tenantId);
  }

  @Put()
  guardar(@CurrentUser() user: JwtPayload, @Body() dto: GuardarAvisosDto) {
    return this.avisos.guardar(user.tenantId, dto);
  }
}
