import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { TipoNegocioPanelGuard } from '../common/tipo-negocio.guard';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { ElegirPlanDto, NombreNegocioDto } from './dto/publicacion.dto';
import { TenantPublicacionService } from './tenant-publicacion.service';

// Pasos 8 a 10 del alta y «Mi liga y QR». El negocio siempre sale de la sesión.
@Roles(Role.DUENO)
@UseGuards(TipoNegocioPanelGuard)
@Controller('tenant')
export class TenantPublicacionController {
  constructor(private readonly publicacion: TenantPublicacionService) {}

  @Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
  @Get('tienda')
  tienda(@CurrentUser() user: JwtPayload) {
    return this.publicacion.tienda(user.tenantId);
  }

  @Get('alta/plan')
  plan(@CurrentUser() user: JwtPayload) {
    return this.publicacion.plan(user.tenantId);
  }

  @Put('alta/plan')
  elegirPlan(@CurrentUser() user: JwtPayload, @Body() dto: ElegirPlanDto) {
    return this.publicacion.elegirPlan(user.tenantId, dto.planId);
  }

  @Get('alta/revision')
  revision(@CurrentUser() user: JwtPayload) {
    return this.publicacion.revision(user.tenantId, user.email);
  }

  @Patch('alta/negocio')
  cambiarNombre(
    @CurrentUser() user: JwtPayload,
    @Body() dto: NombreNegocioDto,
  ) {
    return this.publicacion.cambiarNombre(user.tenantId, dto.nombre);
  }

  @Post('alta/publicar-despues')
  @HttpCode(200)
  publicarDespues(@CurrentUser() user: JwtPayload) {
    return this.publicacion.publicarDespues(user.tenantId);
  }
}
