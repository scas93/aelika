import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { R2StorageService } from '../common/r2-storage.service';
import { validarLogo } from '../common/logo-image';
import { ALTA_PASO_MARCA, pasoAltaPendiente } from '../common/alta-pasos';
import { ColorMarca } from '../../generated/prisma/enums';
import type { ActualizarMarcaDto } from './dto/actualizar-marca.dto';

const INTENTOS_DE_CAMBIO = 5;

/** Carpeta de logos de un negocio en R2. Solo se borra lo que vive aquí. */
export const prefijoLogos = (tenantId: string) => `logos/${tenantId}/`;

/** Marca del negocio (logo y color). El tenantId siempre viene de la sesión, nunca del cliente. */
@Injectable()
export class TenantMarcaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: R2StorageService,
  ) {}

  async obtener(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        nombre: true,
        slug: true,
        tipoStorefront: true,
        logoUrl: true,
        colorMarca: true,
        pasoAlta: true,
      },
    });
    return {
      ...t,
      pasoAlta: pasoAltaPendiente(t.pasoAlta) ?? null,
    };
  }

  async actualizar(tenantId: string, dto: ActualizarMarcaDto) {
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { colorMarca: dto.colorMarca },
    });
    if (dto.terminarPasoAlta) {
      await this.prisma.tenant.updateMany({
        where: { id: tenantId, pasoAlta: ALTA_PASO_MARCA },
        data: { pasoAlta: ALTA_PASO_MARCA + 1 },
      });
    }
    return this.obtener(tenantId);
  }

  async subirLogo(tenantId: string, file: { buffer: Buffer } | undefined) {
    const tipo = validarLogo(file);
    const url = await this.storage.upload(
      `${prefijoLogos(tenantId)}${randomUUID()}.${tipo.ext}`,
      file!.buffer,
      tipo.mime,
    );
    try {
      await this.cambiarLogo(tenantId, url);
    } catch (err) {
      await this.storage.eliminar(url, prefijoLogos(tenantId));
      throw err;
    }
    return this.obtener(tenantId);
  }

  async quitarLogo(tenantId: string) {
    await this.cambiarLogo(tenantId, null);
    return this.obtener(tenantId);
  }

  /**
   * Cambia el logo y borra el anterior. El cambio se condiciona a que el logo siga siendo el que se leyó: con dos subidas
   * a la vez, cada archivo reemplazado lo borra quien lo reemplazó y queda uno solo, sin sobrantes.
   */
  private async cambiarLogo(tenantId: string, nuevo: string | null) {
    for (let i = 0; i < INTENTOS_DE_CAMBIO; i++) {
      const { logoUrl: anterior } = await this.prisma.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { logoUrl: true },
      });
      const { count } = await this.prisma.tenant.updateMany({
        where: { id: tenantId, logoUrl: anterior },
        data: { logoUrl: nuevo },
      });
      if (count !== 1) continue;
      // Quien toca su logo ya configuró su marca (sin logo verá sus iniciales); no pisa un color ya elegido.
      await this.prisma.tenant.updateMany({
        where: { id: tenantId, colorMarca: null },
        data: { colorMarca: ColorMarca.TINTA },
      });
      if (anterior !== nuevo)
        await this.storage.eliminar(anterior, prefijoLogos(tenantId));
      return;
    }
    throw new ConflictException(
      'Tu logo cambió al mismo tiempo desde otro lado. Intenta de nuevo.',
    );
  }
}
