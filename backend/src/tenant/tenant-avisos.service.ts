import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AvisoPedidoNuevoService } from '../notificaciones/aviso-pedido-nuevo.service';
import { ALTA_PASO_AVISOS, pasoAltaPendiente } from '../common/alta-pasos';
import type { GuardarAvisosDto } from '../notificaciones/dto/guardar-avisos.dto';

/** Paso 7 del alta («Cómo te enteras»). Los negocios sin alta por pasos se configuran en Ajustes → Notificaciones. */
@Injectable()
export class TenantAvisosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly avisos: AvisoPedidoNuevoService,
  ) {}

  private async pasoAlta(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { pasoAlta: true },
    });
    return t.pasoAlta;
  }

  async obtener(tenantId: string) {
    return {
      ...(await this.avisos.estado(tenantId)),
      pasoAlta: pasoAltaPendiente(await this.pasoAlta(tenantId)) ?? null,
    };
  }

  async guardar(tenantId: string, dto: GuardarAvisosDto) {
    const paso = await this.pasoAlta(tenantId);
    if (paso == null || paso < ALTA_PASO_AVISOS)
      throw new ConflictException(
        'Este paso no está disponible. Cambia tus avisos en Ajustes.',
      );
    await this.avisos.guardar(tenantId, dto);
    await this.prisma.tenant.update({
      where: { id: tenantId },
      // Repetir el paso no retrocede el avance.
      data: { pasoAlta: Math.max(paso, ALTA_PASO_AVISOS + 1) },
    });
    return this.obtener(tenantId);
  }
}
