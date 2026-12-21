import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { fechaEnMexico, sumarDiasFecha } from '../common/horario';
import { aFecha } from './series';
import { aBase, aCompraVista, bloquearSocio } from './recepcion-vista';
import { resolverCompras } from './compras';
import {
  MSG_SOLICITUD_NO_ENCONTRADA,
  aSolicitud,
  confirmarEnTx,
  conflicto,
  estaViva,
  revisarConCompras,
} from './solicitudes';

const RESUELTA = {
  CONFIRMADA: 'Esta solicitud ya se confirmó.',
  DESCARTADA: 'Esta solicitud ya se descartó.',
  CANCELADA: 'El socio canceló o cambió esta solicitud.',
  PENDIENTE:
    'Esta solicitud ya caducó. El socio puede pedir su paquete de nuevo desde la tienda.',
} as const;

/** Lo que recepción hace con las solicitudes: verlas, confirmar el pago o descartarlas. */
@Injectable()
export class SolicitudesService {
  constructor(private readonly tenantPrisma: TenantPrismaService) {}

  private vivas(socioId?: string) {
    return {
      estado: 'PENDIENTE' as const,
      ultimoDia: { gte: new Date(`${fechaEnMexico()}T00:00:00.000Z`) },
      ...(socioId ? { socioId } : {}),
    };
  }

  async resumen() {
    return {
      pendientes: await this.tenantPrisma.client.solicitudPaquete.count({
        where: this.vivas(),
      }),
    };
  }

  /** Solo las vigentes: una caducada se conserva pero ya no aparece. No escribe nada. */
  async listar(socioId?: string) {
    const db = this.tenantPrisma.client;
    const ahora = new Date();
    const hoy = fechaEnMexico(ahora);
    const filas = await db.solicitudPaquete.findMany({
      where: this.vivas(socioId),
      include: {
        socio: { select: { id: true, nombre: true, telefono: true } },
      },
      orderBy: [{ creadaAt: 'desc' }, { id: 'asc' }],
    });
    if (filas.length === 0) return [];
    const compras = await db.compraPaquete.findMany({
      where: { socioId: { in: filas.map((f) => f.socioId) } },
      orderBy: [{ confirmadaAt: 'asc' }, { id: 'asc' }],
    });
    const paquetes = await db.paquete.findMany({
      where: { id: { in: filas.map((f) => f.paqueteId) } },
      select: { id: true, limitePorPersona: true },
    });
    return filas.map((f) => {
      let seActiva: 'HOY' | 'COLA' | null = null;
      let impedimento: string | null = null;
      try {
        const d = revisarConCompras(
          compras.filter((c) => c.socioId === f.socioId),
          {
            id: f.paqueteId,
            nombre: f.nombrePaquete,
            limitePorPersona:
              paquetes.find((p) => p.id === f.paqueteId)?.limitePorPersona ??
              null,
          },
          f.socio.nombre,
          ahora,
        );
        seActiva = d.tipo === 'ACTIVAR' ? 'HOY' : 'COLA';
      } catch (e) {
        if (!(e instanceof HttpException)) throw e;
        impedimento = e.message;
      }
      return {
        ...aSolicitud(f),
        socio: f.socio,
        caduca:
          aFecha(f.ultimoDia) === hoy
            ? ('HOY' as const)
            : aFecha(f.ultimoDia) === sumarDiasFecha(hoy, 1)
              ? ('MANANA' as const)
              : null,
        seActiva,
        impedimento,
      };
    });
  }

  async confirmar(user: JwtPayload, id: string) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      const inicial = await tx.solicitudPaquete.findFirst({ where: { id } });
      if (!inicial) throw new NotFoundException(MSG_SOLICITUD_NO_ENCONTRADA);
      await bloquearSocio(tx, user.tenantId, inicial.socioId);
      // Se relee con el candado puesto: otra persona pudo resolverla mientras tanto.
      const s = await tx.solicitudPaquete.findFirstOrThrow({ where: { id } });
      if (!estaViva(s, ahora))
        throw conflicto('SOLICITUD_CAMBIO', RESUELTA[s.estado]);
      const socio = await tx.socioGimnasio.findFirstOrThrow({
        where: { id: s.socioId },
      });
      const compra = await confirmarEnTx(tx, s, user.sub, socio.nombre, ahora);
      const filas = await tx.compraPaquete.findMany({
        where: { socioId: s.socioId },
      });
      const usuario = await tx.user.findFirst({
        where: { id: user.sub },
        select: { nombre: true },
      });
      return {
        socio: { id: socio.id, nombre: socio.nombre },
        compra: aCompraVista(
          compra,
          resolverCompras(filas.map(aBase), ahora),
          new Map(usuario ? [[user.sub, usuario.nombre]] : []),
        ),
      };
    });
  }

  /** No toca saldos: solo cierra la solicitud. */
  async descartar(user: JwtPayload, id: string, motivo?: string) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      const inicial = await tx.solicitudPaquete.findFirst({ where: { id } });
      if (!inicial) throw new NotFoundException(MSG_SOLICITUD_NO_ENCONTRADA);
      await bloquearSocio(tx, user.tenantId, inicial.socioId);
      const s = await tx.solicitudPaquete.findFirstOrThrow({ where: { id } });
      if (!estaViva(s, ahora))
        throw conflicto('SOLICITUD_CAMBIO', RESUELTA[s.estado]);
      await tx.solicitudPaquete.update({
        where: { id },
        data: {
          estado: 'DESCARTADA',
          pendienteDe: null,
          resueltaAt: ahora,
          resueltaPorId: user.sub,
          resueltaPorOrigen: 'PANEL',
          motivo: motivo || null,
        },
      });
      return { ok: true };
    });
  }
}
