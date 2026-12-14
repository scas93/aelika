import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ALTA_PASO_VENTA, pasoAltaPendiente } from '../common/alta-pasos';
import {
  DIAS_SEMANA,
  HorarioSemana,
  normalizarHorarioSemana,
} from '../common/horario';
import { GuardarVentaDto } from './dto/guardar-venta.dto';

/**
 * Paso 5 del alta («Cómo vendes»): horario, anticipación y horizonte para recoger en tienda. No toca domicilio. Los
 * negocios sin alta por pasos (`pasoAlta` null) se configuran en Ajustes.
 */
@Injectable()
export class TenantVentaService {
  constructor(private readonly prisma: PrismaService) {}

  async obtener(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        horarioAtencion: true,
        anticipacionPickupMinutos: true,
        diasMaxAgendarPickup: true,
        pasoAlta: true,
      },
    });
    const horario = t.horarioAtencion as HorarioSemana | null;
    return {
      horarioAtencion: horario,
      anticipacionPickupMinutos: t.anticipacionPickupMinutos,
      diasMaxAgendarPickup: t.diasMaxAgendarPickup,
      // Falso = todavía no hay nada elegido y la pantalla propone sus valores iniciales.
      configurado: DIAS_SEMANA.some((d) => horario?.[d]?.abierto),
      pasoAlta: pasoAltaPendiente(t.pasoAlta) ?? null,
    };
  }

  async guardar(tenantId: string, dto: GuardarVentaDto) {
    const horario = normalizarHorarioSemana(dto.horarioAtencion);
    if (!DIAS_SEMANA.some((d) => horario[d].abierto))
      throw new BadRequestException('Abre al menos un día');
    const data = {
      horarioAtencion: horario as object,
      anticipacionPickupMinutos: dto.anticipacionPickupMinutos,
      diasMaxAgendarPickup: dto.diasMaxAgendarPickup,
    };
    // El avance y lo elegido se guardan juntos; repetir el paso (o volver a él más adelante) no retrocede el avance.
    const avanzo = await this.prisma.tenant.updateMany({
      where: { id: tenantId, pasoAlta: ALTA_PASO_VENTA },
      data: { ...data, pasoAlta: ALTA_PASO_VENTA + 1 },
    });
    if (avanzo.count === 0) {
      const repetido = await this.prisma.tenant.updateMany({
        where: { id: tenantId, pasoAlta: { gt: ALTA_PASO_VENTA } },
        data,
      });
      if (repetido.count === 0)
        throw new ConflictException(
          'Este paso no está disponible. Cambia tu horario y tus reglas en Ajustes.',
        );
    }
    return this.obtener(tenantId);
  }
}
