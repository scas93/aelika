import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Tenant } from '../../generated/prisma/client';
import {
  fechaEnMexico,
  isAbiertoAhora,
  HorarioSemana,
} from '../common/horario';
import { cargarDiasCerrados, diaCerrado } from '../common/dias-cerrados';
import { PrismaService } from '../prisma/prisma.service';
import { resolverMensajeBienvenida } from '../common/mensaje-bienvenida';
import { buildStorefrontUrl } from '../common/storefront-url';
import { TIPOS_COMERCIO, exigirTipo } from '../common/tipo-negocio';

@Injectable()
export class InternalService {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async getBotConfig(tenant: Tenant) {
    // Un tipo desconocido no tiene bot ni catálogo: se rechaza (403) en vez de entregarle la configuración de menudeo.
    exigirTipo(tenant.tipoStorefront, TIPOS_COMERCIO, 'configuración del bot', {
      negocio: tenant.slug,
    });
    // Día cerrado (solo menudeo): el bot recibe «cerrado» aunque el horario semanal diga que abre.
    const cierreHoy =
      tenant.tipoStorefront === 'RETAIL_B2C'
        ? diaCerrado(
            await cargarDiasCerrados(this.prisma, tenant.id),
            fechaEnMexico(),
          )
        : null;
    return {
      nombre: tenant.nombre,
      mensajeBienvenida: resolverMensajeBienvenida(tenant.mensajeBienvenida),
      abierto:
        !cierreHoy &&
        isAbiertoAhora(tenant.horarioAtencion as HorarioSemana | null),
      // null salvo en un día cerrado; `nota` puede venir vacía (null).
      diaCerradoHoy: cierreHoy,
      ubicacion: tenant.ubicacion,
      // Un hotel no tiene tienda pública.
      catalogoUrl:
        tenant.tipoStorefront === 'HOTEL' ? null : buildStorefrontUrl(this.configService, tenant.slug, tenant.tipoStorefront),
    };
  }
}
