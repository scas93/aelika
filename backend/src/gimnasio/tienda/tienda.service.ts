import { HttpException, Injectable } from '@nestjs/common';
import type { Tenant } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { acotarATenant } from '../../prisma/tenant-prisma.service';
import {
  fechaEnMexico,
  instanteEnMexico,
  sumarDiasFecha,
} from '../../common/horario';
import { aClase } from '../clases.service';
import {
  agotada,
  estadoDelSocio,
  finEfectivo,
  resolverCompras,
} from '../compras';
import {
  aBase,
  aCompraVista,
  aPaqueteActual,
  alDia,
  bloquearSocio,
} from '../recepcion-vista';
import { liquidarDelSocio } from '../liquidacion';
import { DIAS_DE_VENTANA, ultimoDiaReservable } from '../reservas';
import {
  cancelarEnNucleo,
  reservacionesDelSocio,
  reservarEnNucleo,
  type AutorReserva,
} from '../reservaciones-nucleo';
import { accesoDisponible } from './tienda-config';
import type { SesionDeSocio } from './acceso-socio.service';

/** Los avisos del núcleo hablan de «la persona» (personal); en la tienda se le habla al socio. */
export const MENSAJES_SOCIO: Record<string, string> = {
  YA_RESERVADA: 'Ya tienes reservada esta clase.',
  MISMA_HORA: 'Ya tienes otra clase reservada a esa misma hora.',
  CLASE_LLENA: 'Esta clase se acaba de llenar.',
  SIN_PAQUETE:
    'No tienes un paquete vigente. Cómpralo en recepción para poder reservar.',
  SIN_SALDO: 'Ya no te quedan clases en tu paquete. Compra otro en recepción.',
  YA_MARCADA:
    'Tu asistencia a esta clase ya está registrada, así que no se puede cancelar. Si es un error, avisa en recepción.',
  LLAVE_OTRA_RESERVA:
    'Algo salió mal con ese intento. Recarga la página e inténtalo de nuevo.',
};

async function paraSocio<T>(accion: () => Promise<T>): Promise<T> {
  try {
    return await accion();
  } catch (e) {
    if (e instanceof HttpException) {
      const cuerpo = e.getResponse();
      const code =
        typeof cuerpo === 'object'
          ? (cuerpo as { code?: string }).code
          : undefined;
      if (code && MENSAJES_SOCIO[code])
        throw new HttpException(
          { statusCode: e.getStatus(), code, message: MENSAJES_SOCIO[code] },
          e.getStatus(),
        );
    }
    throw e;
  }
}

const autorDe = (s: SesionDeSocio): AutorReserva => ({
  tenantId: s.tenant.id,
  id: s.socio.id,
  origen: 'SOCIO',
  soloSocioId: s.socio.id,
});

/**
 * Lo que la tienda muestra. Todo sale por aquí recortado: a un visitante nunca le llegan nombres de socios y a un socio, solo lo
 * suyo (sin nombres del personal ni motivos internos).
 */
@Injectable()
export class TiendaGimnasioService {
  constructor(private readonly prisma: PrismaService) {}

  private db(tenantId: string) {
    return acotarATenant(this.prisma, tenantId);
  }

  info(t: Tenant) {
    return {
      nombre: t.nombre,
      logoUrl: t.logoUrl,
      colorMarca: t.colorMarca,
      ubicacion: t.ubicacion,
      horasCancelacion: t.horasCancelacionGimnasio,
      accesoDisponible: accesoDisponible(t),
    };
  }

  /** Hoy y los 7 días siguientes: la misma ventana en la que se puede reservar. */
  async horario(tenantId: string) {
    const ahora = new Date();
    const hoy = fechaEnMexico(ahora);
    const filas = await this.db(tenantId).clase.findMany({
      where: {
        inicio: {
          gte: instanteEnMexico(hoy, '00:00'),
          lt: instanteEnMexico(
            sumarDiasFecha(hoy, DIAS_DE_VENTANA + 1),
            '00:00',
          ),
        },
      },
      include: {
        disciplina: { select: { nombre: true } },
        serie: { select: { dias: true, fechaFin: true } },
      },
      orderBy: [{ inicio: 'asc' }, { createdAt: 'asc' }],
    });
    return {
      hoy,
      hasta: ultimoDiaReservable(hoy),
      clases: filas.map((fila) => {
        const c = aClase(fila, ahora);
        return {
          id: c.id,
          disciplina: c.disciplina,
          instructor: c.instructor,
          fecha: c.fecha,
          hora: c.hora,
          horaFin: c.horaFin,
          duracionMinutos: c.duracionMinutos,
          disponibles: Math.max(0, c.cupo - c.ocupados),
          estado: c.estado,
        };
      }),
    };
  }

  /** Solo los que se pueden comprar en recepción con efectivo; la clase de prueba no se muestra. */
  async paquetes(tenantId: string) {
    const filas = await this.db(tenantId).paquete.findMany({
      where: { visible: true, aceptaEfectivo: true, esPrueba: false },
      orderBy: [{ orden: 'asc' }, { createdAt: 'asc' }],
    });
    return filas.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      clases: p.clases,
      precio: p.precio.toFixed(2),
      precioPorClase:
        p.clases && p.clases > 1 ? p.precio.div(p.clases).toFixed(2) : null,
      masElegido: p.masElegido,
      vigenciaDias: p.vigenciaDias,
    }));
  }

  /** Antes de enseñar nada del socio: cierra lo que dejó una clase cancelada y mete la cola que ya tocaba. */
  private alDiaDelSocio(s: SesionDeSocio, ahora: Date) {
    return this.db(s.tenant.id).$transaction(async (tx) => {
      await bloquearSocio(tx, s.tenant.id, s.socio.id);
      await liquidarDelSocio(tx, s.tenant.id, s.socio.id, ahora);
      return alDia(tx, s.socio.id, ahora);
    });
  }

  private async reservacionesDe(s: SesionDeSocio, ahora: Date) {
    const db = this.db(s.tenant.id);
    const vistas = await reservacionesDelSocio(
      db,
      s.socio.id,
      ahora,
      s.tenant.horasCancelacionGimnasio,
    );
    const delPanel = new Set(
      (
        await db.reservacion.findMany({
          where: { socioId: s.socio.id, canceladaPorOrigen: 'PANEL' },
          select: { id: true },
        })
      ).map((r) => r.id),
    );
    return vistas.map((v) => ({
      id: v.id,
      claseId: v.claseId,
      disciplina: v.disciplina,
      instructor: v.instructor,
      fecha: v.fecha,
      hora: v.hora,
      estado: v.estado,
      /** El gimnasio cambió el horario: se puede cancelar sin perder la clase. */
      cambioDeHorario: v.estado === 'ACTIVA' && v.cancelacionLibre,
      canceladaPorElGimnasio: delPanel.has(v.id),
      puedeCancelar: v.puedeCancelar,
      marcada: v.marcada,
      devolveria: v.devolveria,
      inicio: v.inicio,
      porVenir: v.estado === 'ACTIVA' && new Date(v.inicio) > ahora,
    }));
  }

  async yo(s: SesionDeSocio) {
    const ahora = new Date();
    const filas = await this.alDiaDelSocio(s, ahora);
    const res = resolverCompras(filas.map(aBase), ahora);
    const actual = aPaqueteActual(res, filas);
    const vista = (id: string) =>
      aCompraVista(
        filas.find((f) => f.id === id)!,
        res,
        new Map(),
      );
    const activa = res.activa ? vista(res.activa.id) : null;
    const cola = res.enCola ? vista(res.enCola.id) : null;
    const reservaciones = await this.reservacionesDe(s, ahora);
    const hoy = fechaEnMexico(ahora);
    // Se puede reservar hasta lo que ocurra primero: fin de la vigencia con saldo o fin de la ventana de 8 días.
    const finConSaldo = res.vigentes
      .filter((v) => !agotada(v))
      .map((v) => finEfectivo(v))
      .sort()
      .at(-1);
    const ventana = ultimoDiaReservable(hoy);
    return {
      nombre: s.socio.nombre,
      hoy,
      estadoPaquete: estadoDelSocio(
        res,
        ahora,
        reservaciones.some((r) => r.porVenir),
      ),
      reservaHasta: finConSaldo
        ? finConSaldo < ventana
          ? finConSaldo
          : ventana
        : null,
      horasCancelacion: s.tenant.horasCancelacionGimnasio,
      /** Paquete vigente (con dos, el saldo de ambos); null si no tiene. */
      paquete:
        actual && activa
          ? {
              nombre: actual.nombre,
              ilimitado: actual.ilimitado,
              clasesRestantes: actual.clasesRestantes,
              clasesTotales: activa.clasesTotales,
              venceEl: actual.venceEl,
              vigenciaExtendida: activa.vigenciaExtendidaHasta !== null,
            }
          : null,
      enCola: cola
        ? {
            nombre: cola.paquete,
            clases: cola.clasesTotales,
            vigenciaDias: cola.vigenciaDias,
            empiezaComoMaximoEl: cola.empiezaComoMaximoEl,
          }
        : null,
      tuvoPaquete: res.hayVencidas,
      puedeReservar: res.vigentes.some((v) => !agotada(v)),
      reservaciones,
    };
  }

  /** El horario con las clases que ya son suyas marcadas. */
  async agenda(s: SesionDeSocio) {
    await this.alDiaDelSocio(s, new Date());
    const horario = await this.horario(s.tenant.id);
    const mias = await this.db(s.tenant.id).reservacion.findMany({
      where: {
        socioId: s.socio.id,
        estado: 'ACTIVA',
        claseId: { in: horario.clases.map((c) => c.id) },
      },
      select: { id: true, claseId: true },
    });
    const porClase = new Map(mias.map((r) => [r.claseId, r.id]));
    return {
      ...horario,
      clases: horario.clases.map((c) => ({
        ...c,
        reservacionId: porClase.get(c.id) ?? null,
      })),
    };
  }

  async reservar(s: SesionDeSocio, claseId: string, llave: string) {
    const { reservacion, reutilizada } = await paraSocio(() =>
      reservarEnNucleo(this.db(s.tenant.id), autorDe(s), {
        socioId: s.socio.id,
        claseId,
        llave,
      }),
    );
    return { id: reservacion.id, reutilizada };
  }

  async cancelar(s: SesionDeSocio, id: string) {
    const { devuelta } = await paraSocio(() =>
      cancelarEnNucleo(this.db(s.tenant.id), autorDe(s), id, {}),
    );
    return { id, devuelta };
  }
}
