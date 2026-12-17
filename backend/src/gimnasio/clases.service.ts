import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import {
  fechaEnMexico,
  horaActualMexico,
  instanteEnMexico,
  sumarDiasFecha,
} from '../common/horario';
import {
  aDate,
  aFecha,
  bloquearClases,
  fechasDeSerie,
  ultimoDia,
} from './series';
import { Alcance, CrearClaseDto, EditarClaseDto } from './dto/clase.dto';
import { bloquearSocio } from './recepcion-vista';
import {
  bloquearFilasDeClase,
  liquidarDelSocio,
  sociosPendientes,
} from './liquidacion';

import { estadoDeLista } from './lista';

export const MSG_YA_PASO =
  'Esta clase ya empezó o ya pasó: no se puede cambiar.';
export const MSG_CANCELADA = 'Esta clase está cancelada.';
export const MSG_FECHA_PASADA =
  'Elige una fecha y hora que todavía no hayan pasado.';
export const MSG_MISMA_HORA = 'Ya hay una clase a esa hora, ¿crear otra?';

const conflicto = (code: string, message: string, extra: object = {}) =>
  new ConflictException({ statusCode: 409, message, code, ...extra });

const INCLUIR = {
  disciplina: { select: { nombre: true } },
  serie: { select: { dias: true, fechaFin: true } },
} as const;

type ClaseConDatos = Prisma.ClaseGetPayload<{ include: typeof INCLUIR }>;

function estadoDe(c: ClaseConDatos, ahora: Date) {
  if (c.canceladaAt) return 'CANCELADA';
  const fin = c.inicio.getTime() + c.duracionMinutos * 60_000;
  if (ahora.getTime() >= fin) return 'TERMINADA';
  if (ahora >= c.inicio) return 'EN_CURSO';
  return c.ocupados >= c.cupo ? 'LLENA' : 'PROXIMA';
}

/** Fecha y hora salen ya en hora de Ciudad de México: el navegador no las convierte. */
export function aClase(
  c: ClaseConDatos,
  ahora = new Date(),
  /** Inicio de la última clase de su serie que no está cancelada (null = ninguna). */
  ultimaDeSerie: Date | null = null,
) {
  return {
    id: c.id,
    disciplinaId: c.disciplinaId,
    disciplina: c.disciplina.nombre,
    instructor: c.instructor,
    fecha: fechaEnMexico(c.inicio),
    hora: horaActualMexico(c.inicio),
    horaFin: horaActualMexico(
      new Date(c.inicio.getTime() + c.duracionMinutos * 60_000),
    ),
    duracionMinutos: c.duracionMinutos,
    cupo: c.cupo,
    ocupados: c.ocupados,
    estado: estadoDe(c, ahora),
    lista: estadoDeLista(c, ahora),
    serie: c.serie
      ? {
          dias: c.serie.dias,
          // La última clase real de la serie, no el fin de la ventana: «esta y las siguientes» afecta hasta ahí.
          hasta: ultimaDeSerie ? fechaEnMexico(ultimaDeSerie) : null,
        }
      : null,
  };
}

@Injectable()
export class ClasesService {
  constructor(private readonly tenantPrisma: TenantPrismaService) {}

  /** Las clases de `dias` días de calendario a partir de `desde` (hora de Ciudad de México). */
  async listar(desde: string, dias: number, conReservaciones = false) {
    const filas = await this.tenantPrisma.client.clase.findMany({
      where: {
        inicio: {
          gte: instanteEnMexico(desde, '00:00'),
          lt: instanteEnMexico(sumarDiasFecha(desde, dias), '00:00'),
        },
      },
      include: INCLUIR,
      orderBy: [{ inicio: 'asc' }, { createdAt: 'asc' }],
    });
    const ahora = new Date();
    const reservadas = conReservaciones
      ? await this.reservadasPor(filas.map((c) => c.id))
      : new Map<string, { id: string; socioId: string; socio: string; asistencia: string | null }[]>();
    const serieIds = [
      ...new Set(filas.map((c) => c.serieId).filter((x): x is string => !!x)),
    ];
    const ultimas = serieIds.length
      ? await this.tenantPrisma.client.clase.groupBy({
          by: ['serieId'],
          where: { serieId: { in: serieIds }, canceladaAt: null },
          _max: { inicio: true },
        })
      : [];
    const ultimaDe = new Map(ultimas.map((u) => [u.serieId, u._max.inicio]));
    // Hasta qué día hay clases cargadas: la última por venir que no esté cancelada.
    const ultima = await this.tenantPrisma.client.clase.findFirst({
      where: { canceladaAt: null, inicio: { gt: ahora } },
      orderBy: { inicio: 'desc' },
      select: { inicio: true },
    });
    return {
      hoy: fechaEnMexico(ahora),
      desde,
      cargadasHasta: ultima ? fechaEnMexico(ultima.inicio) : null,
      clases: filas.map((c) => ({
        ...aClase(c, ahora, c.serieId ? (ultimaDe.get(c.serieId) ?? null) : null),
        ...(conReservaciones ? { reservaciones: reservadas.get(c.id) ?? [] } : {}),
      })),
    };
  }

  /** Quién tiene lugar en cada clase (solo las reservaciones activas), para «Hoy». */
  private async reservadasPor(claseIds: string[]) {
    const mapa = new Map<string, { id: string; socioId: string; socio: string; asistencia: string | null }[]>();
    if (claseIds.length === 0) return mapa;
    const filas = await this.tenantPrisma.client.reservacion.findMany({
      where: { claseId: { in: claseIds }, estado: 'ACTIVA' },
      include: { socio: { select: { nombre: true } } },
      orderBy: { createdAt: 'asc' },
    });
    for (const r of filas) {
      const lista = mapa.get(r.claseId) ?? [];
      lista.push({
        id: r.id,
        socioId: r.socioId,
        socio: r.socio.nombre,
        asistencia: r.asistencia,
      });
      mapa.set(r.claseId, lista);
    }
    return mapa;
  }

  async crear(tenantId: string, dto: CrearClaseDto) {
    const ahora = new Date();
    this.exigirFechaReal(dto.fecha);
    await this.exigirDisciplina(dto.disciplinaId);
    const datos = {
      disciplinaId: dto.disciplinaId,
      instructor: dto.instructor,
      cupo: dto.cupo,
      duracionMinutos: dto.duracionMinutos,
    };

    if (!dto.dias) {
      const inicio = instanteEnMexico(dto.fecha, dto.hora);
      if (inicio <= ahora) throw new BadRequestException(MSG_FECHA_PASADA);
      if (!dto.confirmarMismaHora)
        await this.avisarMismaHora(dto.disciplinaId, [inicio]);
      await this.tenantPrisma.client.clase.create({
        data: { ...datos, inicio } as never,
      });
      return { creadas: 1 };
    }

    if (dto.fecha < fechaEnMexico(ahora))
      throw new BadRequestException(MSG_FECHA_PASADA);
    const dias = [...dto.dias].sort((a, b) => a - b);
    const fin = ultimoDia(dto.fecha, dto.periodo ?? 'UNA_SEMANA');
    const fechas = fechasDeSerie(
      { dias, hora: dto.hora },
      dto.fecha,
      fin,
      ahora,
    );
    if (fechas.length === 0) {
      throw new BadRequestException(
        'Con esos días y esa duración no queda ninguna clase. Revisa los días.',
      );
    }
    if (!dto.confirmarMismaHora)
      await this.avisarMismaHora(
        dto.disciplinaId,
        fechas.map((f) => instanteEnMexico(f, dto.hora)),
      );
    // La serie y todas sus clases se crean juntas; después no se genera ninguna.
    await this.tenantPrisma.client.$transaction(async (tx) => {
      const serie = await tx.serieClase.create({
        data: {
          ...datos,
          dias,
          hora: dto.hora,
          fechaInicio: aDate(dto.fecha),
          fechaFin: aDate(fin),
        } as never,
      });
      await tx.clase.createMany({
        data: fechas.map((f) => ({
          ...datos,
          serieId: serie.id,
          fechaSerie: aDate(f),
          inicio: instanteEnMexico(f, dto.hora),
        })) as never,
      });
    });
    return { creadas: fechas.length };
  }

  async editar(tenantId: string, id: string, dto: EditarClaseDto) {
    const ahora = new Date();
    await this.exigirDisciplina(dto.disciplinaId);
    const cambios = {
      disciplinaId: dto.disciplinaId,
      instructor: dto.instructor,
      cupo: dto.cupo,
      duracionMinutos: dto.duracionMinutos,
    };

    await this.tenantPrisma.client.$transaction(async (tx) => {
      await bloquearClases(tx, tenantId);
      // Las filas que se van a tocar se bloquean (por id) antes de leer `ocupados`: una reservación a la vez no se pierde ni deja
      // el cupo por debajo de los lugares ocupados.
      const previa = await tx.clase.findFirst({ where: { id } });
      if (!previa) throw new NotFoundException('Clase no encontrada');
      const afectadas =
        dto.alcance === 'SIGUIENTES' && previa.serieId && previa.fechaSerie
          ? await tx.clase.findMany({
              where: {
                serieId: previa.serieId,
                fechaSerie: { gte: previa.fechaSerie },
              },
              select: { id: true },
            })
          : [{ id }];
      await bloquearFilasDeClase(
        tx,
        tenantId,
        afectadas.map((c) => c.id),
      );
      const clase = await this.claseEditable(tx, id, dto.alcance, ahora);
      const fechaActual = fechaEnMexico(clase.inicio);

      if (dto.alcance === 'SOLO') {
        const fecha = dto.fecha ?? fechaActual;
        this.exigirFechaReal(fecha);
        const inicio = instanteEnMexico(fecha, dto.hora);
        if (inicio <= ahora) throw new BadRequestException(MSG_FECHA_PASADA);
        this.exigirCupo(dto.cupo, clase.ocupados);
        if (inicio.getTime() !== clase.inicio.getTime())
          await this.pasarAReservacionLibre(tx, [clase.id], dto);
        await tx.clase.update({
          where: { id },
          data: { ...cambios, inicio, excepcion: clase.serieId !== null },
        });
        return;
      }

      if (dto.fecha && dto.fecha !== fechaActual) {
        throw new BadRequestException(
          'Con «esta y las siguientes» no se cambia la fecha: cancela la serie y crea otra.',
        );
      }
      const serie = await tx.serieClase.findFirstOrThrow({
        where: { id: clase.serieId! },
      });
      const corte = aFecha(clase.fechaSerie!);
      if (instanteEnMexico(fechaActual, dto.hora) <= ahora) {
        throw new BadRequestException(
          'La nueva hora ya pasó para esta clase. Elige otra hora o edita desde la siguiente.',
        );
      }
      const siguientes = await tx.clase.findMany({
        where: { serieId: serie.id, fechaSerie: { gte: clase.fechaSerie! } },
      });
      // Cambian esta y las que aún no empiezan, salvo las canceladas y las editadas «solo esta».
      const aCambiar = siguientes.filter(
        (c) =>
          c.id === id || (c.inicio > ahora && !c.canceladaAt && !c.excepcion),
      );
      for (const c of aCambiar) this.exigirCupo(dto.cupo, c.ocupados);
      // Las que cambian de hora llevan a sus reservaciones a «cancelación libre» (con confirmación).
      const cambiaHora = aCambiar.filter((c) => {
        const enSuSerie = aFecha(c.fechaSerie!);
        const dia = c.id === id ? fechaActual : enSuSerie;
        return instanteEnMexico(dia, dto.hora).getTime() !== c.inicio.getTime();
      });
      await this.pasarAReservacionLibre(
        tx,
        cambiaHora.map((c) => c.id),
        dto,
      );

      // Parte la serie: la anterior termina un día antes; si no le quedaría nada antes, se edita ella misma.
      let serieId = serie.id;
      const reglas = { ...cambios, hora: dto.hora };
      if (corte > aFecha(serie.fechaInicio)) {
        const nueva = await tx.serieClase.create({
          data: {
            ...reglas,
            dias: serie.dias,
            fechaInicio: clase.fechaSerie!,
            fechaFin: serie.fechaFin,
          } as never,
        });
        serieId = nueva.id;
        await tx.serieClase.update({
          where: { id: serie.id },
          data: { fechaFin: aDate(sumarDiasFecha(corte, -1)) },
        });
        await tx.clase.updateMany({
          where: { id: { in: siguientes.map((c) => c.id) } },
          data: { serieId },
        });
      } else {
        await tx.serieClase.update({ where: { id: serie.id }, data: reglas });
      }
      for (const c of aCambiar) {
        // La elegida se queda en su día aunque antes se hubiera movido «solo esta»; las demás van en su día de la serie.
        const enSuSerie = aFecha(c.fechaSerie!);
        const dia = c.id === id ? fechaActual : enSuSerie;
        await tx.clase.update({
          where: { id: c.id },
          data: {
            ...cambios,
            inicio: instanteEnMexico(dia, dto.hora),
            excepcion: dia !== enSuSerie,
          },
        });
      }
    });
    return { ok: true };
  }

  /** Aviso (no bloquea): ya hay una clase de la misma disciplina a esa hora. Se repite con `confirmarMismaHora`. */
  private async avisarMismaHora(disciplinaId: string, inicios: Date[]) {
    const iguales = await this.tenantPrisma.client.clase.count({
      where: { disciplinaId, canceladaAt: null, inicio: { in: inicios } },
    });
    if (iguales > 0)
      throw conflicto('CLASE_MISMA_HORA', MSG_MISMA_HORA, { clases: iguales });
  }

  /**
   * Cambiar el día o la hora de clases con reservaciones pide confirmar (409 con cuántas hay); ya confirmado, cada una queda como
   * «cancelación libre»: se puede cancelar hasta que empiece la clase y siempre devuelve la clase. Cambiar instructor, disciplina,
   * cupo o duración no las toca.
   */
  private async pasarAReservacionLibre(
    tx: Prisma.TransactionClient,
    claseIds: string[],
    dto: EditarClaseDto,
  ) {
    if (claseIds.length === 0) return;
    const donde = { claseId: { in: claseIds }, estado: 'ACTIVA' as const };
    const n = await tx.reservacion.count({ where: donde });
    if (n === 0) return;
    if (!dto.confirmarReservaciones)
      throw conflicto(
        'CAMBIO_CON_RESERVACIONES',
        `Esta clase tiene ${n} ${n === 1 ? 'reservación' : 'reservaciones'}. Si cambias el día o la hora, ${n === 1 ? 'queda' : 'quedan'} como cancelación libre: ${n === 1 ? 'la persona puede cancelarla' : 'las personas pueden cancelarlas'} sin perder la clase.`,
        { reservaciones: n },
      );
    await tx.reservacion.updateMany({
      where: donde,
      data: { cancelacionLibre: true },
    });
  }

  /**
   * Cancelar la clase (solo esta, o esta y las siguientes): primero se marca (todo o nada); después, socio por socio, cada
   * reservación se cancela, la clase vuelve a su paquete y la vigencia se amplía. Si el proceso se corta a la mitad, repetir la
   * cancelación completa lo que falte sin devolver ni ampliar dos veces.
   */
  async cancelar(tenantId: string, id: string, alcance: Alcance) {
    const ahora = new Date();
    const ids = await this.tenantPrisma.client.$transaction(async (tx) => {
      await bloquearClases(tx, tenantId);
      const existente = await tx.clase.findFirst({ where: { id } });
      if (!existente) throw new NotFoundException('Clase no encontrada');
      // Repetir una cancelación que se cortó: ya está cancelada, pero quedan reservaciones por liquidar.
      if (existente.canceladaAt) {
        const mismas =
          alcance === 'SIGUIENTES' && existente.serieId && existente.fechaSerie
            ? (
                await tx.clase.findMany({
                  where: {
                    serieId: existente.serieId,
                    fechaSerie: { gte: existente.fechaSerie },
                    canceladaAt: { not: null },
                  },
                  select: { id: true },
                })
              ).map((c) => c.id)
            : [id];
        if ((await sociosPendientes(tx, mismas)).length === 0)
          throw new ConflictException(MSG_CANCELADA);
        return mismas;
      }
      const afectadas =
        alcance === 'SIGUIENTES' && existente.serieId && existente.fechaSerie
          ? (
              await tx.clase.findMany({
                where: {
                  serieId: existente.serieId,
                  fechaSerie: { gte: existente.fechaSerie },
                },
                select: { id: true },
              })
            ).map((c) => c.id)
          : [id];
      await bloquearFilasDeClase(tx, tenantId, afectadas);
      const clase = await this.claseEditable(tx, id, alcance, ahora);
      if (alcance === 'SOLO') {
        await tx.clase.update({ where: { id }, data: { canceladaAt: ahora } });
        return [id];
      }
      // La serie termina antes de esta fecha; las anteriores no se tocan.
      await tx.serieClase.update({
        where: { id: clase.serieId! },
        data: {
          fechaFin: aDate(sumarDiasFecha(aFecha(clase.fechaSerie!), -1)),
        },
      });
      const aCancelar = await tx.clase.findMany({
        where: {
          serieId: clase.serieId!,
          fechaSerie: { gte: clase.fechaSerie! },
          inicio: { gt: ahora },
          canceladaAt: null,
        },
        select: { id: true },
      });
      await tx.clase.updateMany({
        where: { id: { in: aCancelar.map((c) => c.id) } },
        data: { canceladaAt: ahora },
      });
      return aCancelar.map((c) => c.id);
    });
    const devueltas = await this.liquidarClases(tenantId, ids);
    return { ok: true, devueltas };
  }

  /** Liquida, socio por socio y cada uno en su propia transacción, las reservaciones de esas clases ya canceladas. */
  async liquidarClases(tenantId: string, claseIds: string[]) {
    const socios = await sociosPendientes(
      this.tenantPrisma.client as unknown as Prisma.TransactionClient,
      claseIds,
    );
    let total = 0;
    for (const socioId of socios) {
      total += await this.tenantPrisma.client.$transaction(async (tx) => {
        await bloquearSocio(tx, tenantId, socioId);
        return liquidarDelSocio(tx, tenantId, socioId, new Date());
      });
    }
    return total;
  }

  private async claseEditable(
    tx: Prisma.TransactionClient,
    id: string,
    alcance: Alcance,
    ahora: Date,
  ) {
    const clase = await tx.clase.findFirst({ where: { id } });
    if (!clase) throw new NotFoundException('Clase no encontrada');
    if (clase.canceladaAt) throw new ConflictException(MSG_CANCELADA);
    if (clase.inicio <= ahora) throw new ConflictException(MSG_YA_PASO);
    if (alcance === 'SIGUIENTES' && !clase.serieId) {
      throw new BadRequestException('Esta clase no se repite.');
    }
    return clase;
  }

  private exigirCupo(cupo: number, ocupados: number) {
    if (cupo < ocupados) {
      throw new ConflictException(
        `El cupo no puede ser menor que los lugares ocupados (${ocupados}).`,
      );
    }
  }

  private exigirFechaReal(fecha: string) {
    const d = aDate(fecha);
    if (Number.isNaN(d.getTime()) || aFecha(d) !== fecha)
      throw new BadRequestException('La fecha no es válida.');
  }

  private async exigirDisciplina(id: string) {
    const d = await this.tenantPrisma.client.disciplina.findFirst({
      where: { id, eliminadaAt: null },
      select: { id: true },
    });
    if (!d) throw new NotFoundException('Disciplina no encontrada');
  }
}
