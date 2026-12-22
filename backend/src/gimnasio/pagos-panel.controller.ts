import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { PrismaService } from '../prisma/prisma.service';
import { TenantService } from '../tenant/tenant.service';
import { FiltrosDePagosDto, ReembolsarDto } from './dto/pagos.dto';
import { PagosGimnasioService } from './pagos-gimnasio.service';
import { PagosPanelService } from './pagos-panel.service';
import { ReembolsosGimnasioService } from './reembolsos-gimnasio.service';
import { RutaDeGimnasio } from './solo-gimnasio.guard';

export type EstadoStripeGimnasio = 'SIN_CONECTAR' | 'EN_PROCESO' | 'CONECTADA';

/**
 * Ajustes › Pagos: conectar la cuenta de Stripe del gimnasio. Solo el Dueño. Reutiliza el alta de cuenta del resto de la
 * plataforma (`TenantService`); en un gimnasio no aplica el interruptor de tarjeta del menudeo: manda la opción de cada paquete.
 */
@RutaDeGimnasio()
@Roles(Role.DUENO)
@Controller('gimnasio/ajustes/pagos')
export class StripeGimnasioController {
  constructor(
    private readonly tenantService: TenantService,
    private readonly prisma: PrismaService,
  ) {}

  /** Sin conectar, en proceso (falta terminar el registro en Stripe) o conectada (ya puede cobrar). */
  @Get()
  async estado(@CurrentUser() user: JwtPayload) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: user.tenantId },
      select: {
        stripeAccountId: true,
        stripeChargesEnabled: true,
        stripeContactEmail: true,
      },
    });
    // Con cuenta, se le pregunta a Stripe (y se refrescan las banderas guardadas); sin Stripe en el entorno, se dice.
    let configurado = true;
    let cobros = t.stripeChargesEnabled;
    let depositos: boolean | null = null;
    if (t.stripeAccountId) {
      try {
        const vivo = await this.tenantService.getStripeStatus(user.tenantId);
        if (vivo.estado === 'con_cuenta') {
          cobros = vivo.chargesEnabled;
          depositos = vivo.payoutsEnabled;
        }
      } catch {
        // Stripe no responde: se muestra lo último que se guardó.
      }
    } else {
      configurado = (await this.tenantService.getStripeStatus(user.tenantId))
        .configurado;
    }
    const estado: EstadoStripeGimnasio = !t.stripeAccountId
      ? 'SIN_CONECTAR'
      : cobros
        ? 'CONECTADA'
        : 'EN_PROCESO';
    return { estado, depositosHabilitados: depositos, configurado };
  }

  /** Da la liga de Stripe para abrir o terminar el registro de la cuenta. */
  @HttpCode(200)
  @Post('conectar')
  conectar(
    @CurrentUser() user: JwtPayload,
    @Headers('origin') origen?: string,
  ) {
    return this.tenantService.createOrContinueStripeAccount(user.tenantId, {
      destino: 'gimnasio',
      origen,
      correoRespaldo: user.email,
    });
  }
}

/** Pagos con tarjeta que se reembolsaron solos (para que Gerente y Dueño lo vean en «Hoy»). */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE)
@Controller('gimnasio/reembolsos-automaticos')
export class ReembolsosAutomaticosController {
  constructor(private readonly pagos: PagosGimnasioService) {}

  @Get()
  listar(@CurrentUser() user: JwtPayload) {
    return this.pagos.reembolsosAutomaticos(user.tenantId);
  }
}

/** «Pagos» (etapa 5b): solo Gerente y Dueño. El Operador recibe 403. */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE)
@Controller('gimnasio/pagos')
export class PagosPanelController {
  constructor(
    private readonly pagos: PagosPanelService,
    private readonly reembolsos: ReembolsosGimnasioService,
  ) {}

  @Get()
  listar(@CurrentUser() user: JwtPayload, @Query() q: FiltrosDePagosDto) {
    return this.pagos.listar(user.tenantId, q);
  }

  /** Disputas abiertas, para la tarjeta de «Hoy». */
  @Get('disputas')
  disputas(@CurrentUser() user: JwtPayload) {
    return this.reembolsos.disputasAbiertas(user.tenantId);
  }

  /** Reembolso total de un pago con tarjeta: motivo y confirmación explícita. */
  @HttpCode(200)
  @Post(':id/reembolsar')
  reembolsar(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReembolsarDto,
  ) {
    return this.reembolsos.reembolsar(user, id, dto.motivo);
  }
}
