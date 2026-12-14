import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import {
  NotificacionAudiencia,
  NotificacionCanalTipo,
  NotificacionEvento,
} from '../../generated/prisma/enums';
import type { Prisma } from '../../generated/prisma/client';
import {
  CODIGO_CORREO_INVALIDO,
  CODIGO_SIN_CANAL,
  MSG_CORREO_AVISOS_INVALIDO,
  MSG_SIN_CANAL_DE_AVISO,
  aplicaAvisoPedidoNuevo,
  canalPuedeEnviar,
  remitenteSeguro,
} from './aviso-pedido-nuevo';
import { telegramDisponible } from './telegram/telegram-disponible';

export interface EleccionAvisos {
  correo: boolean;
  correoDestino?: string;
  telegram: boolean;
}

export interface EstadoAvisoPedidoNuevo {
  /** false = este tipo de negocio no usa «Pedido recibido» (mayoreo, hotel): nunca hay alerta. */
  aplica: boolean;
  /** Hay al menos un canal que hoy avisaría de un pedido nuevo. */
  algunCanal: boolean;
  correo: { activo: boolean; destino: string };
  telegram: {
    activo: boolean;
    conectado: boolean;
    disponible: boolean;
    canalId: string | null;
  };
}

const EVENTO = {
  evento: NotificacionEvento.PEDIDO_RECIBIDO,
  audiencia: NotificacionAudiencia.NEGOCIO,
} as const;

/**
 * Lee y guarda «cómo me entero de un pedido nuevo». Usa PrismaService con `tenantId` explícito en cada operación porque
 * también lo llama el webhook de Telegram, que no tiene sesión.
 */
@Injectable()
export class AvisoPedidoNuevoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private negocio(tenantId: string) {
    return this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { nombre: true, tipoStorefront: true },
    });
  }

  private canales(tenantId: string) {
    return this.prisma.notificacionCanalConfig.findMany({
      where: { tenantId },
      include: { eventos: { where: { tenantId, ...EVENTO } } },
    });
  }

  /** Solo lectura: consultar el estado no crea, enciende ni envía nada. */
  async estado(tenantId: string): Promise<EstadoAvisoPedidoNuevo> {
    const [negocio, canales] = await Promise.all([
      this.negocio(tenantId),
      this.canales(tenantId),
    ]);
    const de = (tipo: NotificacionCanalTipo) =>
      canales.find((c) => c.tipo === tipo);
    const avisa = (c: ReturnType<typeof de>) =>
      Boolean(c && c.activo && c.eventos.some((e) => e.activo));
    const correo = de(NotificacionCanalTipo.CORREO);
    const telegram = de(NotificacionCanalTipo.TELEGRAM);
    const destino = (correo?.config as Record<string, unknown> | undefined)
      ?.correoDestino;
    const aplica = aplicaAvisoPedidoNuevo(negocio.tipoStorefront);
    return {
      aplica,
      algunCanal: canales.some((c) => avisa(c) && canalPuedeEnviar(c)),
      correo: {
        activo: avisa(correo) && canalPuedeEnviar(correo!),
        destino: typeof destino === 'string' ? destino : '',
      },
      telegram: {
        activo: avisa(telegram) && canalPuedeEnviar(telegram!),
        conectado: Boolean(telegram && canalPuedeEnviar(telegram)),
        disponible: telegramDisponible(this.config),
        canalId: telegram?.id ?? null,
      },
    };
  }

  /**
   * Guarda la elección y deja «Pedido recibido» activado en cada canal elegido y utilizable. Exige que quede al menos uno.
   * Telegram elegido sin conectar no cuenta. No toca ningún otro evento ni envía nada.
   */
  async guardar(
    tenantId: string,
    eleccion: EleccionAvisos,
  ): Promise<EstadoAvisoPedidoNuevo> {
    const negocio = await this.negocio(tenantId);
    if (!aplicaAvisoPedidoNuevo(negocio.tipoStorefront))
      throw new ForbiddenException(
        'Los avisos de pedidos nuevos son de negocios de menudeo',
      );

    const destino = (eleccion.correoDestino ?? '').trim();
    if (eleccion.correo && !isEmail(destino))
      throw new BadRequestException({
        statusCode: 400,
        code: CODIGO_CORREO_INVALIDO,
        message: MSG_CORREO_AVISOS_INVALIDO,
      });

    const canales = await this.canales(tenantId);
    const correo = canales.find((c) => c.tipo === NotificacionCanalTipo.CORREO);
    const telegram = canales.find(
      (c) => c.tipo === NotificacionCanalTipo.TELEGRAM,
    );
    const porTelegram = Boolean(
      eleccion.telegram && telegram && canalPuedeEnviar(telegram),
    );
    if (!eleccion.correo && !porTelegram)
      throw new BadRequestException({
        statusCode: 400,
        code: CODIGO_SIN_CANAL,
        message: MSG_SIN_CANAL_DE_AVISO,
      });

    await this.prisma.$transaction(async (tx) => {
      if (eleccion.correo) {
        const anterior = (correo?.config ?? {}) as Record<string, unknown>;
        const nombre = anterior.nombreRemitente;
        const config = {
          ...anterior,
          nombreRemitente:
            typeof nombre === 'string' && nombre.trim()
              ? nombre
              : remitenteSeguro(negocio.nombre),
          correoDestino: destino,
        } as Prisma.InputJsonObject;
        const canal = await tx.notificacionCanalConfig.upsert({
          where: {
            tenantId_tipo: { tenantId, tipo: NotificacionCanalTipo.CORREO },
          },
          create: {
            tenantId,
            tipo: NotificacionCanalTipo.CORREO,
            config,
            activo: true,
          },
          update: { config, activo: true },
        });
        await this.encender(tx, tenantId, canal.id);
      } else if (correo) {
        await this.apagar(tx, tenantId, correo.id);
      }

      if (porTelegram) {
        await tx.notificacionCanalConfig.updateMany({
          where: { id: telegram!.id, tenantId },
          data: { activo: true },
        });
        await this.encender(tx, tenantId, telegram!.id);
      } else if (telegram) {
        await this.apagar(tx, tenantId, telegram.id);
      }
    });
    return this.estado(tenantId);
  }

  /** El Dueño acaba de conectar Telegram (webhook): queda avisando sin que tenga que encender nada más. Solo menudeo. */
  async activarTelegramRecienConectado(tenantId: string): Promise<void> {
    const negocio = await this.negocio(tenantId);
    if (!aplicaAvisoPedidoNuevo(negocio.tipoStorefront)) return;
    const canal = await this.prisma.notificacionCanalConfig.findUnique({
      where: {
        tenantId_tipo: { tenantId, tipo: NotificacionCanalTipo.TELEGRAM },
      },
    });
    if (!canal) return;
    await this.prisma.notificacionCanalConfig.updateMany({
      where: { id: canal.id, tenantId },
      data: { activo: true },
    });
    await this.encender(this.prisma, tenantId, canal.id);
  }

  private encender(
    db: PrismaService | Prisma.TransactionClient,
    tenantId: string,
    canalConfigId: string,
  ) {
    return db.notificacionEventoConfig.upsert({
      where: {
        tenantId_evento_audiencia_canalConfigId: {
          tenantId,
          ...EVENTO,
          canalConfigId,
        },
      },
      create: { tenantId, ...EVENTO, canalConfigId, activo: true },
      update: { activo: true },
    });
  }

  private apagar(
    db: Prisma.TransactionClient,
    tenantId: string,
    canalConfigId: string,
  ) {
    return db.notificacionEventoConfig.updateMany({
      where: { tenantId, ...EVENTO, canalConfigId },
      data: { activo: false },
    });
  }
}
