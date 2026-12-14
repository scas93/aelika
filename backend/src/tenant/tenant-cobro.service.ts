import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { ALTA_PASO_COBRO, pasoAltaPendiente } from '../common/alta-pasos';
import {
  MSG_SIN_METODO_ACTIVO,
  tarjetaDisponible,
} from '../common/metodos-pago';
import { GuardarCobroDto } from './dto/guardar-cobro.dto';

const SELECT = {
  aceptaEfectivo: true,
  aceptaTarjeta: true,
  stripeAccountId: true,
  stripeChargesEnabled: true,
  stripePayoutsEnabled: true,
  pasoAlta: true,
} as const;

/** Paso 6 del alta («Cómo cobras»). Los negocios sin alta por pasos se configuran en Ajustes → Pagos. */
@Injectable()
export class TenantCobroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
  ) {}

  async obtener(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: SELECT,
    });
    return {
      aceptaEfectivo: t.aceptaEfectivo,
      aceptaTarjeta: t.aceptaTarjeta,
      stripeCuenta: Boolean(t.stripeAccountId),
      chargesEnabled: t.stripeChargesEnabled,
      payoutsEnabled: t.stripePayoutsEnabled,
      stripeDisponible: this.stripe.configurado !== false,
      pasoAlta: pasoAltaPendiente(t.pasoAlta) ?? null,
    };
  }

  async guardar(tenantId: string, dto: GuardarCobroDto) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: SELECT,
    });
    if (t.pasoAlta == null || t.pasoAlta < ALTA_PASO_COBRO)
      throw new ConflictException(
        'Este paso no está disponible. Cambia tus métodos de pago en Ajustes.',
      );
    if (
      !dto.aceptaEfectivo &&
      !tarjetaDisponible({ ...t, aceptaTarjeta: dto.aceptaTarjeta })
    )
      throw new BadRequestException(MSG_SIN_METODO_ACTIVO);
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        aceptaEfectivo: dto.aceptaEfectivo,
        aceptaTarjeta: dto.aceptaTarjeta,
        // Repetir el paso no retrocede el avance.
        pasoAlta: Math.max(t.pasoAlta, ALTA_PASO_COBRO + 1),
      },
    });
    return this.obtener(tenantId);
  }
}
