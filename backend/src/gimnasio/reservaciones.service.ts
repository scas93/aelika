import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { fechaEnMexico, horaActualMexico } from '../common/horario';
import { ClasesService } from './clases.service';
import { agotada, resolverCompras } from './compras';
import {
  aBase,
  alDia,
  bloquearSocio,
  PRISMA_UNIQUE,
} from './recepcion-vista';
import {
  bloquearComprasDeSocio,
  bloquearFilasDeClase,
  liquidarDelSocio,
} from './liquidacion';
import {
  DIAS_DE_VENTANA,
  decidirCancelacion,
  diaDeClase,
  elegirPaquete,
  ultimoDiaReservable,
  verificarVentana,
} from './reservas';
import { CancelarReservacionDto, ReservarDto } from './dto/reservacion.dto';

export const MSG_LLENA = 'Esta clase se acaba de llenar';
export const MSG_YA_RESERVADA = 'Ya tiene reservada esta clase.';
export const MSG_MISMA_HORA = 'Ya tiene otra clase reservada a esa misma hora.';
export const MSG_YA_CANCELADA = 'Esta reservación ya está cancelada.';
export const MSG_LLAVE_OTRA_RESERVA =
  'Este intento ya se usó para otra reservación. Recarga la página e intenta de nuevo.';
export const MSG_SOLO_GERENTE =
  'Solo un Gerente o el Dueño puede devolver una clase cancelada tarde.';
export const MSG_YA_MARCADA =
  'Esta persona ya tiene su asistencia marcada en la lista, por eso no se puede cancelar. Si fue un error, quita la marca en la lista de la clase y luego cancela.';
export const MSG_MOTIVO = 'Escribe el motivo para devolver la clase.';

const fechaTexto = (fecha: string) =>
  new Intl.DateTimeFormat('es-MX', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${fecha}T12:00:00Z`));

const rechazo = (code: string, message: string, extra: object = {}) =>
  new ConflictException({ statusCode: 409, message, code, ...extra });

/** Cómo se ve una reservación en la ficha del socio. */
export type EstadoReservacionVista =
  | 'ACTIVA'
  | 'CANCELADA_DEVUELTA'
  | 'CANCELADA_PERDIDA'
  | 'CLASE_CANCELADA'
  | 'COMPRA_ANULADA';

@Injectable()
export class ReservacionesService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly clases: ClasesService,
  ) {}

  /**
   * Las clases que se pueden reservar (hoy y 7 días más), de solo lectura; con `socioId` marca las que ese socio ya tiene.
   * Es lo único de la agenda que ve el Operador: no edita ni cancela clases.
   */
  async agenda(desde: string | undefined, dias: number, socioId?: string) {
    const hoy = fechaEnMexico();
    const tope = ultimoDiaReservable(hoy);
    const inicio = desde && desde > hoy ? desde : hoy;
    const lista = await this.clases.listar(
      inicio,
      Math.max(1, Math.min(dias, DIAS_DE_VENTANA + 1)),
    );
    const clases = lista.clases.filter((c) => c.fecha <= tope);
    let propias = new Set<string>();
    if (socioId) {
      const filas = await this.tenantPrisma.client.reservacion.findMany({
        where: {
          socioId,
          estado: 'ACTIVA',
          claseId: { in: clases.map((c) => c.id) },
        },
        select: { claseId: true },
      });
      propias = new Set(filas.map((f) => f.claseId));
    }
    return {
      hoy,
      hasta: tope,
      clases: clases.map((c) => ({ ...c, reservadaPorSocio: propias.has(c.id) })),
    };
  }

  /**
   * Reservar: descuenta una clase del paquete y toma el lugar en una sola acción. Candados: socio → clase → paquete. Si dos
   * personas quieren el último lugar, la segunda recibe «Esta clase se acaba de llenar» y su saldo no cambia.
   */
  async reservar(user: JwtPayload, dto: ReservarDto) {
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      await bloquearSocio(tx, user.tenantId, dto.socioId);
      if (!(await tx.socioGimnasio.findFirst({ where: { id: dto.socioId } })))
        throw new NotFoundException('Socio no encontrado');
      await bloquearFilasDeClase(tx, user.tenantId, [dto.claseId]);

      // Mismo intento (doble toque): devuelve la misma reservación.
      const intento = await tx.reservacion.findFirst({
        where: { llave: dto.llave },
      });
      if (intento) {
        if (
          intento.socioId !== dto.socioId ||
          intento.claseId !== dto.claseId
        )
          throw rechazo('LLAVE_OTRA_RESERVA', MSG_LLAVE_OTRA_RESERVA);
        return { reservacion: await this.vista(tx, intento.id), reutilizada: true };
      }

      // Las clases canceladas por el gimnasio que aún no se liquidan se cierran antes de contar el saldo.
      await liquidarDelSocio(tx, user.tenantId, dto.socioId, ahora);

      const clase = await tx.clase.findFirst({ where: { id: dto.claseId } });
      if (!clase) throw new NotFoundException('Clase no encontrada');
      const fuera = verificarVentana(clase, ahora);
      if (fuera) throw rechazo(fuera.codigo, fuera.mensaje);

      const previa = await tx.reservacion.findFirst({
        where: { claseId: clase.id, socioId: dto.socioId },
      });
      if (previa?.estado === 'ACTIVA')
        throw rechazo('YA_RESERVADA', MSG_YA_RESERVADA);
      const mismaHora = await tx.reservacion.findFirst({
        where: {
          socioId: dto.socioId,
          estado: 'ACTIVA',
          claseId: { not: clase.id },
          clase: { inicio: clase.inicio, canceladaAt: null },
        },
      });
      if (mismaHora) throw rechazo('MISMA_HORA', MSG_MISMA_HORA);
      if (clase.ocupados >= clase.cupo) throw rechazo('CLASE_LLENA', MSG_LLENA);

      await bloquearComprasDeSocio(tx, user.tenantId, dto.socioId);
      const filas = await alDia(tx, dto.socioId, ahora);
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

      // Los dos contadores se mueven aquí y en ningún otro lado sin estos candados; el CHECK de la base es la red de seguridad.
      await tx.clase.update({
        where: { id: clase.id },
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
        llave: dto.llave,
        estado: 'ACTIVA' as const,
        cancelacionLibre: false,
        creadaPorId: user.sub,
        createdAt: ahora,
        canceladaAt: null,
        canceladaPorId: null,
        resultado: null,
        motivo: null,
        asistencia: null,
        marcadaPor: null,
        marcadaPorId: null,
        marcadaAt: null,
        agregadaEnRecepcion: false,
      };
      // Volver a reservar una clase que se canceló reutiliza su fila: la historia queda en los movimientos.
      const reservacion = previa
        ? await tx.reservacion.update({ where: { id: previa.id }, data: datos })
        : await tx.reservacion.create({
            data: { ...datos, claseId: clase.id, socioId: dto.socioId } as never,
          });
      await tx.movimientoClases.create({
        data: {
          socioId: dto.socioId,
          compraId: compra.id,
          reservacionId: reservacion.id,
          claseId: clase.id,
          tipo: 'DESCUENTO',
          cantidad: limitada ? 1 : 0,
          porId: user.sub,
        } as never,
      });
      // Si el saldo del paquete llegó a 0 y había uno en cola, entra en este momento (su día 1 es hoy).
      await alDia(tx, dto.socioId, ahora);
      return { reservacion: await this.vista(tx, reservacion.id), reutilizada: false };
    }).catch((e: unknown) => {
      // Dos intentos a la vez con la misma llave: el índice único frena al segundo; no es un error para quien toca dos veces.
      if ((e as { code?: string }).code === PRISMA_UNIQUE)
        throw rechazo('YA_RESERVADA', MSG_YA_RESERVADA);
      throw e;
    });
  }

  /**
   * Cancelar una reservación. Con N horas o más (el límite exacto cuenta) la clase vuelve al paquete; con menos se pierde. Gerente
   * y Dueño pueden devolverla de todos modos, con motivo. N es el valor de Ajustes en este momento.
   */
  async cancelar(user: JwtPayload, id: string, dto: CancelarReservacionDto) {
    if (dto.devolver) {
      if (user.rol !== 'GERENTE' && user.rol !== 'DUENO')
        throw new ForbiddenException(MSG_SOLO_GERENTE);
      if (!dto.motivo?.trim()) throw new BadRequestException(MSG_MOTIVO);
    }
    return this.tenantPrisma.client.$transaction(async (tx) => {
      const ahora = new Date();
      const inicial = await tx.reservacion.findFirst({ where: { id } });
      if (!inicial) throw new NotFoundException('Reservación no encontrada');
      await bloquearSocio(tx, user.tenantId, inicial.socioId);
      await bloquearFilasDeClase(tx, user.tenantId, [inicial.claseId]);
      // Si el gimnasio ya canceló la clase, la liquidación pendiente cierra esta reservación (con devolución).
      await liquidarDelSocio(tx, user.tenantId, inicial.socioId, ahora);
      const r = await tx.reservacion.findFirst({
        where: { id },
        include: { clase: true },
      });
      if (!r) throw new NotFoundException('Reservación no encontrada');
      if (r.estado !== 'ACTIVA') throw rechazo('YA_CANCELADA', MSG_YA_CANCELADA);
      if (r.asistencia)
        throw rechazo('YA_MARCADA', MSG_YA_MARCADA);

      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: user.tenantId },
        select: { horasCancelacionGimnasio: true },
      });
      const decision = decidirCancelacion(
        r,
        ahora,
        tenant.horasCancelacionGimnasio,
        dto.devolver === true,
      );
      if ('error' in decision)
        throw rechazo(decision.error.codigo, decision.error.mensaje);

      await bloquearComprasDeSocio(tx, user.tenantId, r.socioId);
      await tx.reservacion.update({
        where: { id },
        data: {
          estado: 'CANCELADA',
          resultado: decision.resultado,
          canceladaAt: ahora,
          canceladaPorId: user.sub,
          motivo: decision.indulto ? (dto.motivo?.trim() ?? null) : null,
        },
      });
      await tx.clase.updateMany({
        where: { id: r.claseId, ocupados: { gt: 0 } },
        data: { ocupados: { decrement: 1 } },
      });
      if (decision.resultado === 'DEVUELTA') {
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
              reservacionId: id,
              claseId: r.claseId,
              tipo: 'DEVOLUCION',
              cantidad: 1,
              motivo: decision.indulto ? dto.motivo?.trim() : null,
              porId: user.sub,
            } as never,
          });
        }
      }
      return {
        reservacion: await this.vista(tx, id),
        devuelta: decision.resultado === 'DEVUELTA',
        indulto: decision.indulto,
      };
    });
  }

  /** Las reservaciones de un socio para su ficha: primero las próximas. */
  async delSocio(
    tx: Pick<Prisma.TransactionClient, 'reservacion'>,
    socioId: string,
    ahora: Date,
    horas: number,
  ) {
    const filas = await tx.reservacion.findMany({
      where: { socioId },
      include: {
        clase: { include: { disciplina: { select: { nombre: true } } } },
        compra: { select: { nombrePaquete: true } },
      },
    });
    const vistas = filas.map((r) => {
      const decision = decidirCancelacion(r, ahora, horas, false);
      return {
        id: r.id,
        claseId: r.claseId,
        disciplina: r.clase.disciplina.nombre,
        instructor: r.clase.instructor,
        fecha: fechaEnMexico(r.clase.inicio),
        hora: horaActualMexico(r.clase.inicio),
        inicio: r.clase.inicio,
        paquete: r.compra.nombrePaquete,
        estado: estadoVista(r),
        cancelacionLibre: r.cancelacionLibre,
        /** Solo las activas de clases que aún no empiezan se pueden cancelar. */
        puedeCancelar:
          r.estado === 'ACTIVA' && !r.asistencia && !('error' in decision),
        /** Ya tiene asistencia marcada: no se cancela mientras tenga marca. */
        marcada: r.estado === 'ACTIVA' && !!r.asistencia,
        /** Si se cancelara ahora, ¿la clase vuelve al paquete? */
        devolveria: !('error' in decision) && decision.resultado === 'DEVUELTA',
        horasCancelacion: horas,
        motivo: r.motivo,
      };
    });
    const activas = vistas
      .filter((v) => v.estado === 'ACTIVA')
      .sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
    const resto = vistas
      .filter((v) => v.estado !== 'ACTIVA')
      .sort((a, b) => b.inicio.getTime() - a.inicio.getTime());
    return [...activas, ...resto].map((v) => ({ ...v, inicio: v.inicio.toISOString() }));
  }

  /** ¿Le quedan reservaciones por venir? (Sin clases solo si el saldo es 0 y no tiene ninguna.) */
  async tienePorVenir(
    tx: Pick<Prisma.TransactionClient, 'reservacion'>,
    socioId: string,
    ahora: Date,
  ) {
    return (
      (await tx.reservacion.count({
        where: {
          socioId,
          estado: 'ACTIVA',
          clase: { inicio: { gt: ahora }, canceladaAt: null },
        },
      })) > 0
    );
  }

  private async vista(tx: Prisma.TransactionClient, id: string) {
    const r = await tx.reservacion.findFirstOrThrow({
      where: { id },
      include: {
        clase: { include: { disciplina: { select: { nombre: true } } } },
        compra: true,
      },
    });
    const restantes =
      r.compra.clasesTotales === null
        ? null
        : Math.max(0, r.compra.clasesTotales - r.compra.clasesUsadas);
    return {
      id: r.id,
      claseId: r.claseId,
      socioId: r.socioId,
      disciplina: r.clase.disciplina.nombre,
      fecha: fechaEnMexico(r.clase.inicio),
      hora: horaActualMexico(r.clase.inicio),
      estado: estadoVista(r),
      paquete: r.compra.nombrePaquete,
      clasesRestantes: restantes,
      agotado: agotada(r.compra),
    };
  }
}

function estadoVista(r: {
  estado: 'ACTIVA' | 'CANCELADA';
  resultado:
    | 'DEVUELTA'
    | 'PERDIDA'
    | 'CLASE_CANCELADA'
    | 'COMPRA_ANULADA'
    | 'QUITADA_EN_LISTA'
    | null;
}): EstadoReservacionVista {
  if (r.estado === 'ACTIVA') return 'ACTIVA';
  if (r.resultado === 'DEVUELTA' || r.resultado === 'QUITADA_EN_LISTA')
    return 'CANCELADA_DEVUELTA';
  if (r.resultado === 'CLASE_CANCELADA') return 'CLASE_CANCELADA';
  if (r.resultado === 'COMPRA_ANULADA') return 'COMPRA_ANULADA';
  return 'CANCELADA_PERDIDA';
}
