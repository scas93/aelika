import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Prisma } from '../../generated/prisma/client';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { fechaEnMexico, horaActualMexico } from '../common/horario';
import { resolverCompras } from './compras';
import { aBase, alDia, bloquearSocio } from './recepcion-vista';
import { bloquearComprasDeSocio, bloquearFilasDeClase } from './liquidacion';
import { diaDeClase, elegirPaquete } from './reservas';
import {
  contar,
  diaPermitido,
  estadoDeLista,
  exigirListaAbierta,
  exigirPuedeCerrar,
  listaCerrada,
  marcaEfectiva,
  type Asistencia,
  type ErrorDeLista,
  type OrigenDeMarca,
} from './lista';

const rechazo = (code: string, message: string) =>
  new ConflictException({ statusCode: 409, message, code });
const aRechazo = (e: ErrorDeLista) => rechazo(e.codigo, e.mensaje);

export const MSG_DIA_NO_PERMITIDO =
  'Solo puedes tomar la lista de las clases de hoy y de ayer.';
export const MSG_CUPO = 'La clase está llena: no hay lugar para agregar a más personas.';
export const MSG_MISMA_HORA = 'Ya tiene otra clase reservada a esa misma hora.';
export const MSG_YA_EN_LISTA = 'Ya está en la lista de esta clase.';
export const MSG_SOLO_RECEPCION =
  'Solo se puede quitar a quien se agregó en recepción. Quien reservó cancela su reservación.';

const fechaTexto = (fecha: string) =>
  new Intl.DateTimeFormat('es-MX', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${fecha}T12:00:00Z`));

/**
 * Cierra la lista de una clase dentro de una transacción: lo que nadie marcó queda «No asistió» puesto por el sistema. Repetirlo
 * no cambia nada (solo toca reservaciones sin marca). Quien llama ya tiene la fila de la clase bloqueada.
 */
export async function cerrarListaEnTx(
  tx: Prisma.TransactionClient,
  claseId: string,
  por: OrigenDeMarca,
  porId: string | null,
  ahora: Date,
) {
  const r = await tx.reservacion.updateMany({
    where: { claseId, estado: 'ACTIVA', asistencia: null },
    data: {
      asistencia: 'NO_ASISTIO',
      marcadaPor: 'SISTEMA',
      marcadaPorId: null,
      marcadaAt: ahora,
    },
  });
  await tx.clase.update({
    where: { id: claseId },
    data: {
      listaCerradaAt: ahora,
      listaCerradaPor: por,
      listaCerradaPorId: porId,
    },
  });
  return r.count;
}

@Injectable()
export class ListaService {
  constructor(private readonly tenantPrisma: TenantPrismaService) {}

  private exigirDia(user: JwtPayload, inicio: Date) {
    if (!diaPermitido(user.rol, diaDeClase(inicio), fechaEnMexico()))
      throw new ForbiddenException(MSG_DIA_NO_PERMITIDO);
  }

  private async claseDe(tx: Prisma.TransactionClient, id: string) {
    const clase = await tx.clase.findFirst({
      where: { id },
      include: { disciplina: { select: { nombre: true } } },
    });
    if (!clase) throw new NotFoundException('Clase no encontrada');
    return clase;
  }

  /** La lista de una clase: quién está, su marca y el estado. Lo que ve la pantalla es lo mismo antes y después del cierre guardado. */
  async ver(user: JwtPayload, claseId: string) {
    const db = this.tenantPrisma.client;
    const clase = await db.clase.findFirst({
      where: { id: claseId },
      include: { disciplina: { select: { nombre: true } } },
    });
    if (!clase) throw new NotFoundException('Clase no encontrada');
    this.exigirDia(user, clase.inicio);
    const ahora = new Date();
    const cerrada = listaCerrada(clase, ahora);
    const filas = await db.reservacion.findMany({
      where: { claseId, estado: 'ACTIVA' },
      include: {
        socio: { select: { nombre: true, telefono: true } },
        compra: { select: { nombrePaquete: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const personas = filas.map((r) => {
      const m = marcaEfectiva(
        { asistencia: r.asistencia, marcadaPor: r.marcadaPor },
        cerrada,
      );
      return {
        id: r.id,
        socioId: r.socioId,
        nombre: r.socio.nombre,
        telefono: r.socio.telefono,
        paquete: r.compra.nombrePaquete,
        asistencia: m.asistencia,
        marcadaPor: m.marcadaPor,
        agregadaEnRecepcion: r.agregadaEnRecepcion,
      };
    });
    return {
      clase: {
        id: clase.id,
        disciplina: clase.disciplina.nombre,
        instructor: clase.instructor,
        fecha: fechaEnMexico(clase.inicio),
        hora: horaActualMexico(clase.inicio),
        horaFin: horaActualMexico(
          new Date(clase.inicio.getTime() + clase.duracionMinutos * 60_000),
        ),
        cupo: clase.cupo,
        ocupados: clase.ocupados,
        cancelada: !!clase.canceladaAt,
      },
      estado: estadoDeLista(clase, ahora),
      cerradaA: clase.listaCerradaAt,
      conteo: contar(personas),
      personas,
    };
  }

  /** Marcar (o desmarcar con `null`) a una persona. Solo con la lista abierta. */
  async marcar(
    user: JwtPayload,
    reservacionId: string,
    asistencia: Asistencia | null,
  ) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      const previa = await tx.reservacion.findFirst({
        where: { id: reservacionId },
      });
      if (!previa) throw new NotFoundException('Reservación no encontrada');
      await bloquearFilasDeClase(tx, user.tenantId, [previa.claseId]);
      const clase = await this.claseDe(tx, previa.claseId);
      this.exigirDia(user, clase.inicio);
      const err = exigirListaAbierta(clase, ahora);
      if (err) throw aRechazo(err);
      const r = await tx.reservacion.findFirst({ where: { id: reservacionId } });
      if (!r || r.estado !== 'ACTIVA')
        throw rechazo('YA_CANCELADA', 'Esta reservación ya está cancelada.');
      await tx.reservacion.update({
        where: { id: reservacionId },
        data: asistencia
          ? {
              asistencia,
              marcadaPor: 'PERSONA',
              marcadaPorId: user.sub,
              marcadaAt: ahora,
            }
          : {
              asistencia: null,
              marcadaPor: null,
              marcadaPorId: null,
              marcadaAt: null,
            },
      });
      return { id: reservacionId, asistencia };
    });
  }

  /** «Cerrar lista»: solo cuando la clase ya empezó; lo que no se marcó queda «No asistió» (sistema). */
  async cerrar(user: JwtPayload, claseId: string) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      await bloquearFilasDeClase(tx, user.tenantId, [claseId]);
      const clase = await this.claseDe(tx, claseId);
      this.exigirDia(user, clase.inicio);
      const err = exigirPuedeCerrar(clase, ahora);
      if (err) throw aRechazo(err);
      const sinMarcar = await cerrarListaEnTx(tx, claseId, 'PERSONA', user.sub, ahora);
      return { cerrada: true, sinMarcar };
    });
  }

  /**
   * Reabrir: el Operador, hoy y ayer; Gerente y Dueño, cualquier día. Las marcas del sistema vuelven a «sin marcar»; las de una
   * persona se conservan. Se vuelve a cerrar sola en el siguiente corte de las 3 am.
   */
  async reabrir(user: JwtPayload, claseId: string) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      await bloquearFilasDeClase(tx, user.tenantId, [claseId]);
      const clase = await this.claseDe(tx, claseId);
      this.exigirDia(user, clase.inicio);
      if (clase.canceladaAt)
        throw rechazo('CLASE_CANCELADA', 'Esta clase está cancelada: no tiene lista.');
      if (!listaCerrada(clase, ahora))
        throw rechazo('LISTA_ABIERTA', 'La lista ya está abierta.');
      await tx.reservacion.updateMany({
        where: { claseId, estado: 'ACTIVA', marcadaPor: 'SISTEMA' },
        data: {
          asistencia: null,
          marcadaPor: null,
          marcadaPorId: null,
          marcadaAt: null,
        },
      });
      await tx.clase.update({
        where: { id: claseId },
        data: {
          listaCerradaAt: null,
          listaCerradaPor: null,
          listaCerradaPorId: null,
          listaReabiertaAt: ahora,
          listaReabiertaPorId: user.sub,
        },
      });
      return { reabierta: true };
    });
  }

  /**
   * Agregar a quien llegó sin reservar: descuenta una clase del paquete válido el día de la clase. No aplica la ventana de 7 días
   * ni «la clase ya empezó»; sí vigencia, saldo, cupo y la regla de dos clases a la misma hora.
   */
  async agregar(user: JwtPayload, claseId: string, socioId: string) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      await bloquearSocio(tx, user.tenantId, socioId);
      if (!(await tx.socioGimnasio.findFirst({ where: { id: socioId } })))
        throw new NotFoundException('Socio no encontrado');
      await bloquearFilasDeClase(tx, user.tenantId, [claseId]);
      const clase = await this.claseDe(tx, claseId);
      this.exigirDia(user, clase.inicio);
      const err = exigirListaAbierta(clase, ahora);
      if (err) throw aRechazo(err);

      const previa = await tx.reservacion.findFirst({
        where: { claseId, socioId },
      });
      if (previa?.estado === 'ACTIVA')
        throw rechazo('YA_RESERVADA', MSG_YA_EN_LISTA);
      const mismaHora = await tx.reservacion.findFirst({
        where: {
          socioId,
          estado: 'ACTIVA',
          claseId: { not: claseId },
          clase: { inicio: clase.inicio, canceladaAt: null },
        },
      });
      if (mismaHora) throw rechazo('MISMA_HORA', MSG_MISMA_HORA);
      if (clase.ocupados >= clase.cupo) throw rechazo('CLASE_LLENA', MSG_CUPO);

      await bloquearComprasDeSocio(tx, user.tenantId, socioId);
      const filas = await alDia(tx, socioId, ahora);
      const res = resolverCompras(filas.map(aBase), ahora);
      const eleccion = elegirPaquete(
        res.vigentes,
        res.enCola,
        diaDeClase(clase.inicio),
        fechaTexto,
      );
      if ('error' in eleccion)
        throw rechazo(eleccion.error.codigo, eleccion.error.mensaje);
      const compra = eleccion.compra;

      await tx.clase.update({
        where: { id: claseId },
        data: { ocupados: { increment: 1 } },
      });
      const limitada = compra.clasesTotales !== null;
      if (limitada)
        await tx.compraPaquete.update({
          where: { id: compra.id },
          data: { clasesUsadas: { increment: 1 } },
        });
      const datos = {
        compraId: compra.id,
        estado: 'ACTIVA' as const,
        cancelacionLibre: false,
        creadaPorId: user.sub,
        creadaPorOrigen: 'PANEL' as const,
        createdAt: ahora,
        canceladaAt: null,
        canceladaPorId: null,
        canceladaPorOrigen: null,
        resultado: null,
        motivo: null,
        asistencia: null,
        marcadaPor: null,
        marcadaPorId: null,
        marcadaAt: null,
        agregadaEnRecepcion: true,
      };
      const llave = `lista-${randomUUID()}`;
      const reservacion = previa
        ? await tx.reservacion.update({
            where: { id: previa.id },
            data: { ...datos, llave },
          })
        : await tx.reservacion.create({
            data: { ...datos, llave, claseId, socioId } as never,
          });
      await tx.movimientoClases.create({
        data: {
          socioId,
          compraId: compra.id,
          reservacionId: reservacion.id,
          claseId,
          tipo: 'DESCUENTO',
          cantidad: limitada ? 1 : 0,
          porId: user.sub,
          porOrigen: 'PANEL',
        } as never,
      });
      await alDia(tx, socioId, ahora);
      return { id: reservacion.id };
    });
  }

  /** Quitar a alguien agregado en recepción, con la lista abierta: la clase vuelve a su paquete. */
  async quitar(user: JwtPayload, reservacionId: string) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      const inicial = await tx.reservacion.findFirst({
        where: { id: reservacionId },
      });
      if (!inicial) throw new NotFoundException('Reservación no encontrada');
      await bloquearSocio(tx, user.tenantId, inicial.socioId);
      await bloquearFilasDeClase(tx, user.tenantId, [inicial.claseId]);
      const clase = await this.claseDe(tx, inicial.claseId);
      this.exigirDia(user, clase.inicio);
      const err = exigirListaAbierta(clase, ahora);
      if (err) throw aRechazo(err);
      const r = await tx.reservacion.findFirst({ where: { id: reservacionId } });
      if (!r || r.estado !== 'ACTIVA')
        throw rechazo('YA_CANCELADA', 'Esta reservación ya está cancelada.');
      if (!r.agregadaEnRecepcion)
        throw rechazo('NO_AGREGADA_EN_RECEPCION', MSG_SOLO_RECEPCION);

      await bloquearComprasDeSocio(tx, user.tenantId, r.socioId);
      await tx.reservacion.update({
        where: { id: reservacionId },
        data: {
          estado: 'CANCELADA',
          resultado: 'QUITADA_EN_LISTA',
          canceladaAt: ahora,
          canceladaPorId: user.sub,
          canceladaPorOrigen: 'PANEL',
          asistencia: null,
          marcadaPor: null,
          marcadaPorId: null,
          marcadaAt: null,
        },
      });
      await tx.clase.updateMany({
        where: { id: r.claseId, ocupados: { gt: 0 } },
        data: { ocupados: { decrement: 1 } },
      });
      const compra = await tx.compraPaquete.findFirstOrThrow({
        where: { id: r.compraId },
      });
      if (compra.clasesTotales !== null && compra.clasesUsadas > 0) {
        await tx.compraPaquete.update({
          where: { id: compra.id },
          data: { clasesUsadas: { decrement: 1 } },
        });
        await tx.movimientoClases.create({
          data: {
            socioId: r.socioId,
            compraId: compra.id,
            reservacionId,
            claseId: r.claseId,
            tipo: 'DEVOLUCION',
            cantidad: 1,
            motivo: 'Quitada de la lista',
            porId: user.sub,
            porOrigen: 'PANEL',
          } as never,
        });
      }
      return { quitada: true };
    });
  }
}
