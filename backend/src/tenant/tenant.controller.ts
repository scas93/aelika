import { Body, Controller, Get, Headers, HttpCode, Patch, Post } from '@nestjs/common';
import { TenantService } from './tenant.service';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { ConectarStripeDto } from './dto/conectar-stripe.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../../generated/prisma/enums';
import type { JwtPayload } from '../common/types/jwt-payload.type';

// The Dueño administers business settings — same criterion as /users.
@Roles(Role.DUENO)
@Controller('tenant')
export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  @Get('me')
  getMine(@CurrentUser() user: JwtPayload) {
    return this.tenantService.getMine(user.tenantId);
  }

  @Patch('me')
  updateMine(@CurrentUser() user: JwtPayload, @Body() dto: UpdateTenantDto) {
    return this.tenantService.updateMine(user.tenantId, dto);
  }

  // Publica la tienda (borrador → publicada). Idempotente; sin requisitos previos. Solo Admin (el @Roles de la clase).
  @Post('me/publicar')
  @HttpCode(200)
  publicar(@CurrentUser() user: JwtPayload) {
    return this.tenantService.publicar(user.tenantId);
  }

  @Get('me/modalidades-cobro/uso')
  usoModalidadesCobro(@CurrentUser() user: JwtPayload) {
    return this.tenantService.usoModalidadesCobro(user.tenantId);
  }

  @Post('me/regenerate-bot-key')
  regenerateBotKey(@CurrentUser() user: JwtPayload) {
    return this.tenantService.regenerateBotKey(user.tenantId);
  }

  @Post('me/stripe-account')
  createStripeAccount(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ConectarStripeDto,
    @Headers('origin') origen?: string,
  ) {
    return this.tenantService.createOrContinueStripeAccount(user.tenantId, {
      destino: dto.destino,
      origen,
      correoRespaldo: user.email,
    });
  }

  @Get('me/stripe-status')
  getStripeStatus(@CurrentUser() user: JwtPayload) {
    return this.tenantService.getStripeStatus(user.tenantId);
  }
}
