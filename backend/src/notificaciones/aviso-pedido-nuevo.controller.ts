import { Body, Controller, Get, Put } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { AvisoPedidoNuevoService } from './aviso-pedido-nuevo.service';
import { GuardarAvisosDto } from './dto/guardar-avisos.dto';

// Ajustes → Notificaciones y la alerta del panel. Solo el Admin; el negocio sale siempre de la sesión.
@Roles(Role.DUENO)
@Controller('notificaciones/pedido-nuevo')
export class AvisoPedidoNuevoController {
  constructor(private readonly avisos: AvisoPedidoNuevoService) {}

  @Get()
  estado(@CurrentUser() user: JwtPayload) {
    return this.avisos.estado(user.tenantId);
  }

  @Put()
  guardar(@CurrentUser() user: JwtPayload, @Body() dto: GuardarAvisosDto) {
    return this.avisos.guardar(user.tenantId, dto);
  }
}
