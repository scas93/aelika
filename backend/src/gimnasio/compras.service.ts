import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { fechaEnMexico } from '../common/horario';
import { aDate } from './series';
import { exigirTelefonoGimnasio } from './telefono';
import { RegistrarCompraDto } from './dto/recepcion.dto';
import { agotada, resolverCompras } from './compras';
import {
  aSolicitud,
  confirmarEnTx,
  conflicto,
  pendienteViva,
  revisarCompra,
} from './solicitudes';
import { bloquearFilasDeClase, liquidarDelSocio } from './liquidacion';
import {
  PRISMA_UNIQUE,
  aBase,
  aCompraVista,
  alDia,
  bloquearSocio,
  bloquearTelefono,
} from './recepcion-vista';
import { aSocio, duplicado } from './socios.service';
import { MSG_ANULAR_TARJETA } from './pagos-gimnasio';

export const MSG_PAQUETE_NO_DISPONIBLE = 'Ese paquete no está disponible.';
export const MSG_PRUEBA_EN_RECEPCION =
  'La clase de prueba no se vende en recepción: se compra en la tienda.';
export const MSG_SIN_EFECTIVO =
  'Este paquete solo se paga con tarjeta, así que no se vende en recepción.';
export const MSG_SOCIO = 'Elige un socio o agrega uno nuevo.';
export const MSG_LLAVE_OTRA_COMPRA =
  'Este intento ya se usó para otra compra. Recarga la página e intenta de nuevo.';
export const MSG_YA_CERRADA = (estado: string) =>
  `Esta compra ya está ${estado === 'DESHECHA' ? 'deshecha' : 'anulada'}.`;
export const MSG_USADA =
  'Este paquete ya tiene clases usadas o reservaciones: no se puede deshacer. Usa «Anular por reembolso».';

@Injectable()
export class ComprasService {
  constructor(private readonly tenantPrisma: TenantPrismaService) {}

  /** Los paquetes que se pueden vender en recepción: visibles, con efectivo y que no sean la clase de prueba. Solo lo necesario. */
  async vendibles() {
    const filas = await this.tenantPrisma.client.paquete.findMany({
      where: { visible: true, aceptaEfectivo: true, esPrueba: false },
      orderBy: [{ orden: 'asc' }, { createdAt: 'asc' }],
    });
    return filas.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      clases: p.clases,
      precio: p.precio.toFixed(2),
      vigenciaDias: p.vigenciaDias,
    }));
  }

  /**
   * Registra y confirma en un solo paso. Reenviar el mismo intento (misma `llave`) devuelve la misma compra; una segunda compra
   * intencional lleva otra llave y entra a la cola. Todo se valida antes: en efectivo no hay a quién reembolsar.
   */
  async registrar(user: JwtPayload, dto: RegistrarCompraDto) {
    if (!!dto.socioId === !!dto.socio) throw new BadRequestException(MSG_SOCIO);
    const telefono = dto.socio ? exigirTelefonoGimnasio(dto.socio.telefono) : null;
    // Dos intentos a la vez con la misma llave chocan en el índice único: el segundo se repite y encuentra al primero.
    for (let intento = 0; ; intento++) {
      try {
        return await this.intentar(user, dto, telefono);
      } catch (e) {
        if (
          (e as { code?: string }).code === PRISMA_UNIQUE &&
          intento === 0
        )
          continue;
        if ((e as { code?: string }).code === PRISMA_UNIQUE)
          throw duplicado();
        throw e;
      }
    }
  }

  private intentar(
    user: JwtPayload,
    dto: RegistrarCompraDto,
    telefono: string | null,
  ) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      // 1. El socio (nuevo o existente) y su fila de espera.
      let socioId: string;
      if (dto.socio && telefono) {
        await bloquearTelefono(tx, user.tenantId, telefono);
        const existente = await tx.socioGimnasio.findFirst({
          where: { telefono },
          select: { id: true },
        });
        const reintento = await tx.compraPaquete.findFirst({
          where: { llave: dto.llave },
        });
        if (reintento) return this.respuesta(tx, reintento.id, true, dto);
        if (existente) throw duplicado(existente.id);
        // tenantId lo inyecta la extensión (ver TenantPrismaService).
        socioId = (
          await tx.socioGimnasio.create({
            data: {
              nombre: dto.socio.nombre,
              telefono,
              creadoPorId: user.sub,
            } as never,
          })
        ).id;
      } else {
        socioId = dto.socioId!;
        await bloquearSocio(tx, user.tenantId, socioId);
        const reintento = await tx.compraPaquete.findFirst({
          where: { llave: dto.llave },
        });
        if (reintento) return this.respuesta(tx, reintento.id, true, dto);
        if (!(await tx.socioGimnasio.findFirst({ where: { id: socioId } })))
          throw new NotFoundException('Socio no encontrado');
      }

      const socio = await tx.socioGimnasio.findFirstOrThrow({
        where: { id: socioId },
      });

      // 2. Si el socio pidió un paquete en la tienda, quien registra tiene que haberlo visto (`solicitudId`).
      const pendiente = await pendienteViva(tx, socioId, ahora);
      if (dto.solicitudId && pendiente?.id !== dto.solicitudId)
        throw conflicto(
          'SOLICITUD_CAMBIO',
          'La solicitud de este socio cambió mientras registrabas. Revisa de nuevo.',
        );
      if (pendiente && !dto.solicitudId)
        throw conflicto(
          'SOLICITUD_PENDIENTE',
          `${socio.nombre} tiene una solicitud pendiente: «${pendiente.nombrePaquete}». Revísala antes de registrar.`,
          { solicitud: aSolicitud(pendiente) },
        );
      // El mismo paquete que pidió: es confirmar su solicitud, al precio que vio (aunque el paquete haya cambiado).
      if (pendiente && pendiente.paqueteId === dto.paqueteId) {
        const compra = await confirmarEnTx(
          tx,
          pendiente,
          user.sub,
          socio.nombre,
          ahora,
          dto.llave,
        );
        return this.respuesta(tx, compra.id, false, dto);
      }

      // 3. El paquete: solo los vendibles en recepción, aunque el cliente mande otro. Luego, las reglas.
      const paquete = await tx.paquete.findFirst({ where: { id: dto.paqueteId } });
      if (!paquete || !paquete.visible)
        throw new NotFoundException(MSG_PAQUETE_NO_DISPONIBLE);
      if (paquete.esPrueba) throw new ConflictException(MSG_PRUEBA_EN_RECEPCION);
      if (!paquete.aceptaEfectivo) throw new ConflictException(MSG_SIN_EFECTIVO);
      const decision = await revisarCompra(tx, socioId, paquete, socio.nombre, ahora);

      // 4. Confirmar: se copian nombre, precio, clases y vigencia; los cambios posteriores del paquete no las alteran.
      const compra = await tx.compraPaquete.create({
        data: {
          socioId,
          paqueteId: paquete.id,
          llave: dto.llave,
          origen: 'RECEPCION',
          nombrePaquete: paquete.nombre,
          precio: paquete.precio,
          clasesTotales: paquete.clases,
          vigenciaDias: paquete.vigenciaDias,
          inicioDia: decision.tipo === 'ACTIVAR' ? aDate(decision.inicioDia) : null,
          confirmadaAt: ahora,
          confirmadaPorId: user.sub,
        } as never,
      });
      // Compró otro: lo que había pedido ya no aplica.
      if (pendiente)
        await tx.solicitudPaquete.update({
          where: { id: pendiente.id },
          data: {
            estado: 'DESCARTADA',
            pendienteDe: null,
            resueltaAt: ahora,
            resueltaPorId: user.sub,
            resueltaPorOrigen: 'PANEL',
            motivo: 'Se registró otro paquete en recepción.',
          },
        });
      return this.respuesta(tx, compra.id, false, dto);
    });
  }

  /** «Deshacer»: solo sin uso ni reservaciones; la compra deja de contar para el límite por persona. */
  deshacer(user: JwtPayload, id: string, motivo: string) {
    return this.cerrar(user, id, 'DESHECHA', motivo);
  }

  /** «Anular por reembolso»: admite uso; la compra sigue contando para el límite. Hoy solo la marca (no hay cobros con tarjeta). */
  anular(user: JwtPayload, id: string, motivo: string) {
    return this.cerrar(user, id, 'ANULADA', motivo);
  }

  private async cerrar(
    user: JwtPayload,
    id: string,
    nuevo: 'DESHECHA' | 'ANULADA',
    motivo: string,
  ) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      const inicial = await tx.compraPaquete.findFirst({ where: { id } });
      if (!inicial) throw new NotFoundException('Compra no encontrada');
      // Una compra pagada con tarjeta no se deshace ni se anula aquí: no devolvería el dinero. El reembolso es desde Pagos.
      if (
        inicial.origen === 'EN_LINEA' ||
        (await tx.intentoPagoPaquete.findFirst({
          where: { compraId: id },
          select: { id: true },
        }))
      )
        throw conflicto('REEMBOLSO_CON_TARJETA', MSG_ANULAR_TARJETA);
      await bloquearSocio(tx, user.tenantId, inicial.socioId);
      // Lo que el gimnasio canceló y quedó sin liquidar se cierra antes: así no cuenta como reservación activa.
      await liquidarDelSocio(tx, user.tenantId, inicial.socioId, ahora);
      const filas = await alDia(tx, inicial.socioId, ahora);
      const compra = filas.find((c) => c.id === id)!;
      if (compra.estado !== 'CONFIRMADA')
        throw new ConflictException(MSG_YA_CERRADA(compra.estado));
      if (nuevo === 'DESHECHA' && compra.clasesUsadas > 0)
        throw new ConflictException(MSG_USADA);
      // Deshacer lo bloquea cualquier reservación activa (también con Ilimitado: no hay saldo, cuentan las reservaciones);
      // las canceladas con devolución no estorban. Anular cancela las futuras y libera sus lugares, sin devolver la clase.
      const activas = await tx.reservacion.findMany({
        where: { compraId: id, estado: 'ACTIVA' },
        include: { clase: { select: { inicio: true } } },
        orderBy: { claseId: 'asc' },
      });
      if (nuevo === 'DESHECHA' && activas.length > 0)
        throw new ConflictException(MSG_USADA);
      if (nuevo === 'ANULADA') {
        const futuras = activas.filter((r) => r.clase.inicio > ahora);
        await bloquearFilasDeClase(
          tx,
          user.tenantId,
          futuras.map((r) => r.claseId),
        );
        for (const r of futuras) {
          await tx.reservacion.update({
            where: { id: r.id },
            data: {
              estado: 'CANCELADA',
              resultado: 'COMPRA_ANULADA',
              canceladaAt: ahora,
              canceladaPorId: user.sub,
              canceladaPorOrigen: 'PANEL',
            },
          });
          await tx.clase.updateMany({
            where: { id: r.claseId, ocupados: { gt: 0 } },
            data: { ocupados: { decrement: 1 } },
          });
        }
      }
      const res = resolverCompras(filas.map(aBase), ahora);
      await tx.compraPaquete.update({
        where: { id },
        data: {
          estado: nuevo,
          cerradaAt: ahora,
          cerradaPorId: user.sub,
          motivo,
        },
      });
      // Si ya no queda un paquete vigente con clases y hay uno en cola, este empieza en ese momento (su día 1 es hoy).
      const restantes = resolverCompras(
        filas.filter((c) => c.id !== id).map(aBase),
        ahora,
      );
      if (res.enCola && restantes.vigentes.every(agotada)) {
        await tx.compraPaquete.update({
          where: { id: res.enCola.id },
          data: { inicioDia: aDate(fechaEnMexico(ahora)) },
        });
      }
      return { ok: true, estado: nuevo };
    });
  }

  private async respuesta(
    tx: Prisma.TransactionClient,
    compraId: string,
    reutilizada: boolean,
    dto: RegistrarCompraDto,
  ) {
    const compra = await tx.compraPaquete.findFirstOrThrow({
      where: { id: compraId },
    });
    if (compra.paqueteId !== dto.paqueteId || (dto.socioId && compra.socioId !== dto.socioId))
      throw new ConflictException(MSG_LLAVE_OTRA_COMPRA);
    const socio = await tx.socioGimnasio.findFirstOrThrow({
      where: { id: compra.socioId },
    });
    const filas = await tx.compraPaquete.findMany({
      where: { socioId: compra.socioId },
    });
    const res = resolverCompras(filas.map(aBase), new Date());
    const usuario = await tx.user.findFirst({
      where: { id: compra.confirmadaPorId },
      select: { nombre: true },
    });
    const vista = aCompraVista(
      compra,
      res,
      new Map(usuario ? [[compra.confirmadaPorId, usuario.nombre]] : []),
    );
    return {
      socio: aSocio(socio),
      compra: vista,
      enCola: vista.estado === 'EN_COLA',
      reutilizada,
    };
  }
}
