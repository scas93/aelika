import {
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Tenant } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { acotarATenant } from '../../prisma/tenant-prisma.service';
import {
  fechaEnMexico,
  instanteEnMexico,
  sumarDiasFecha,
} from '../../common/horario';
import {
  MSG_SOLICITUD_NO_ENCONTRADA,
  aSolicitud,
  conflicto,
  estaViva,
  pendienteViva,
  revisarCompra,
  ultimoDiaDeSolicitud,
} from '../solicitudes';
import { aDate, aFecha } from '../series';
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
import { horarioVisible } from '../recepcion-datos';
import { liquidarDelSocio } from '../liquidacion';
import { DIAS_DE_VENTANA, ultimoDiaReservable } from '../reservas';
import {
  cancelarEnNucleo,
  reservacionesDelSocio,
  reservarEnNucleo,
  type AutorReserva,
} from '../reservaciones-nucleo';
import { PagosGimnasioService } from '../pagos-gimnasio.service';
import { accesoDisponible } from './tienda-config';
import type { SesionDeSocio } from './acceso-socio.service';

/** Los avisos del núcleo hablan de «la persona» (personal); en la tienda se le habla al socio. */
export const MENSAJES_SOCIO: Record<string, string> = {
  YA_RESERVADA: 'Ya tienes reservada esta clase.',
  MISMA_HORA: 'Ya tienes otra clase reservada a esa misma hora.',
  CLASE_LLENA: 'Esta clase se acaba de llenar.',
  YA_MARCADA:
    'Tu asistencia a esta clase ya está registrada, así que no se puede cancelar. Si es un error, avisa en recepción.',
  LLAVE_OTRA_RESERVA:
    'Algo salió mal con ese intento. Recarga la página e inténtalo de nuevo.',
};

/** Dónde se compra hoy un paquete en este gimnasio; null si ahora no hay ninguno que se pueda comprar. */
export type DondeComprar =
  | 'aquí o en recepción'
  | 'aquí con tarjeta'
  | 'en recepción'
  | null;

/** Avisos que mandan a comprar: dicen dónde según lo que el gimnasio acepta. `original` es el texto del núcleo. */
export const MENSAJES_DE_COMPRA: Record<
  string,
  (donde: DondeComprar, original: string) => string
> = {
  SIN_PAQUETE: (donde) =>
    `No tienes un paquete vigente. ${donde ? `Cómpralo ${donde}` : 'Necesitas uno'} para poder reservar.`,
  SIN_SALDO: (donde) =>
    `Ya no te quedan clases en tu paquete.${donde ? ` Compra otro ${donde}.` : ''}`,
  CLASE_FUERA_DE_VIGENCIA: (donde, original) =>
    donde && original.endsWith('necesitas un paquete nuevo.')
      ? `${original} Cómpralo ${donde}.`
      : original,
};

async function paraSocio<T>(
  donde: () => Promise<DondeComprar>,
  accion: () => Promise<T>,
): Promise<T> {
  try {
    return await accion();
  } catch (e) {
    if (e instanceof HttpException) {
      const cuerpo = e.getResponse();
      const { code, message: original } = (
        typeof cuerpo === 'object' ? cuerpo : {}
      ) as { code?: string; message?: string };
      if (code) {
        const message = MENSAJES_DE_COMPRA[code]
          ? MENSAJES_DE_COMPRA[code](await donde(), original ?? '')
          : MENSAJES_SOCIO[code];
        if (message)
          throw new HttpException(
            { statusCode: e.getStatus(), code, message },
            e.getStatus(),
          );
      }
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly pagos: PagosGimnasioService,
  ) {}

  private db(tenantId: string) {
    return acotarATenant(this.prisma, tenantId);
  }

  async info(t: Tenant) {
    const tarjetaDisponible = this.pagos.tarjetaDisponible(t);
    // Sin Stripe conectado, los paquetes de solo tarjeta se ocultan: la tienda lo dice en lugar de callarlo. La prueba se oculta
    // sin decir nada.
    const ocultosPorTarjeta = tarjetaDisponible
      ? 0
      : await this.db(t.id).paquete.count({
          where: {
            visible: true,
            esPrueba: false,
            aceptaEfectivo: false,
            aceptaTarjeta: true,
          },
        });
    return {
      tarjetaDisponible,
      hayPaquetesSoloTarjeta: ocultosPorTarjeta > 0,
      nombre: t.nombre,
      logoUrl: t.logoUrl,
      logoFondo: t.logoFondo,
      colorMarca: t.colorMarca,
      ubicacion: t.ubicacion,
      // Recepción: solo en la tienda de este gimnasio. Sin dato, null y la tienda no muestra nada.
      telefono: t.numeroAtencion,
      horario: horarioVisible(t.horarioAtencion),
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

  /**
   * Lo que se puede comprar: los de efectivo y, con Stripe conectado, los de tarjeta. Sin Stripe, los de solo tarjeta no salen.
   * La clase de prueba solo sale si hoy se puede cobrar con tarjeta: a un visitante, y a un socio que además la pueda comprar.
   */
  async paquetes(t: Tenant, socioId?: string) {
    const conectado = this.pagos.tarjetaDisponible(t);
    const ahora = new Date();
    const prueba = socioId
      ? await this.pagos.puedeVerPrueba(t.id, socioId, ahora)
      : { elegible: false, yaUsada: false };
    const filas = await this.db(t.id).paquete.findMany({
      where: { visible: true },
      orderBy: [{ orden: 'asc' }, { createdAt: 'asc' }],
    });
    const visibles = filas.filter((p) =>
      p.esPrueba
        ? conectado && p.aceptaTarjeta && (!socioId || prueba.elegible)
        : p.aceptaEfectivo || (p.aceptaTarjeta && conectado),
    );
    return visibles.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      clases: p.clases,
      precio: p.precio.toFixed(2),
      precioPorClase:
        p.clases && p.clases > 1 ? p.precio.div(p.clases).toFixed(2) : null,
      masElegido: p.masElegido,
      vigenciaDias: p.vigenciaDias,
      esPrueba: p.esPrueba,
      efectivo: p.aceptaEfectivo && !p.esPrueba,
      tarjeta: p.aceptaTarjeta && conectado,
    }));
  }

  /** Según lo que este socio ve en venta: la prueba solo cuenta si la puede comprar. */
  private async dondeComprar(s: SesionDeSocio): Promise<DondeComprar> {
    const lista = await this.paquetes(s.tenant, s.socio.id);
    const efectivo = lista.some((p) => p.efectivo);
    if (lista.some((p) => p.tarjeta))
      return efectivo ? 'aquí o en recepción' : 'aquí con tarjeta';
    return efectivo ? 'en recepción' : null;
  }

  /** «Tu clase de prueba ya fue usada»: solo si el gimnasio la ofrece con tarjeta y este socio ya la compró. */
  async pruebaYaUsada(t: Tenant, socioId: string) {
    if (!this.pagos.tarjetaDisponible(t)) return false;
    const hay = await this.db(t.id).paquete.count({
      where: { visible: true, esPrueba: true, aceptaTarjeta: true },
    });
    if (hay === 0) return false;
    return (await this.pagos.puedeVerPrueba(t.id, socioId, new Date())).yaUsada;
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
      solicitud: await this.solicitudDe(s, filas, ahora),
      tarjetaDisponible: this.pagos.tarjetaDisponible(s.tenant),
      pruebaYaUsada: await this.pruebaYaUsada(s.tenant, s.socio.id),
      pagoReembolsado: await this.pagos.reembolsoReciente(s, ahora),
      puedeReservar: res.vigentes.some((v) => !agotada(v)),
      reservaciones,
    };
  }

  /**
   * Lo que el inicio enseña de lo que pidió: la pendiente vigente, o la última si caducó y después no pidió ni compró nada.
   * No escribe: la caducidad se calcula aquí.
   */
  private async solicitudDe(
    s: SesionDeSocio,
    compras: { confirmadaAt: Date }[],
    ahora: Date,
  ) {
    const ultima = await this.db(s.tenant.id).solicitudPaquete.findFirst({
      where: { socioId: s.socio.id },
      orderBy: [{ creadaAt: 'desc' }, { id: 'desc' }],
    });
    if (!ultima || ultima.estado !== 'PENDIENTE') return null;
    if (estaViva(ultima, ahora))
      return { ...aSolicitud(ultima), estado: 'PENDIENTE' as const };
    if (compras.some((c) => c.confirmadaAt > ultima.creadaAt)) return null;
    return { ...aSolicitud(ultima), estado: 'CADUCADA' as const };
  }

  /**
   * Pide un paquete para pagarlo en recepción. Una sola pendiente por socio (candado del socio y `pendienteDe` único); la
   * misma `llave` devuelve la misma solicitud. Con `reemplaza` se cambia el paquete y se conserva la fecha límite.
   */
  async pedirPaquete(
    s: SesionDeSocio,
    dto: { paqueteId: string; precio: string; llave: string; reemplaza?: string },
  ) {
    const socioId = s.socio.id;
    return this.db(s.tenant.id).$transaction(async (tx) => {
      const ahora = new Date();
      await bloquearSocio(tx, s.tenant.id, socioId);
      const reintento = await tx.solicitudPaquete.findFirst({
        where: { llave: dto.llave, socioId },
      });
      if (reintento) return aSolicitud(reintento);

      const pendiente = await pendienteViva(tx, socioId, ahora);
      if (dto.reemplaza && pendiente?.id !== dto.reemplaza)
        throw conflicto(
          'SOLICITUD_CAMBIO',
          'Tu solicitud cambió. Revísala antes de continuar.',
        );
      if (pendiente && !dto.reemplaza)
        throw conflicto('SOLICITUD_PENDIENTE', 'Ya tienes una solicitud.', {
          solicitud: aSolicitud(pendiente),
        });
      if (pendiente && pendiente.paqueteId === dto.paqueteId)
        return aSolicitud(pendiente);

      const paquete = await tx.paquete.findFirst({
        where: {
          id: dto.paqueteId,
          visible: true,
          aceptaEfectivo: true,
          esPrueba: false,
        },
      });
      if (!paquete)
        throw new NotFoundException(
          'Ese paquete ya no está disponible. Elige otro.',
        );
      if (paquete.precio.toFixed(2) !== dto.precio)
        throw conflicto(
          'PRECIO_CAMBIO',
          `El precio de «${paquete.nombre}» cambió. Revísalo y vuelve a pedirlo.`,
        );
      await revisarCompra(tx, socioId, paquete, null, ahora);

      // Suelta el lugar: la anterior (cambio) o una que ya caducó y nadie había vuelto a tocar.
      if (pendiente)
        await tx.solicitudPaquete.update({
          where: { id: pendiente.id },
          data: {
            estado: 'CANCELADA',
            pendienteDe: null,
            resueltaAt: ahora,
            resueltaPorId: socioId,
            resueltaPorOrigen: 'SOCIO',
            motivo: 'Cambió de paquete.',
          },
        });
      await tx.solicitudPaquete.updateMany({
        where: { pendienteDe: socioId },
        data: { pendienteDe: null },
      });
      const hoy = fechaEnMexico(ahora);
      const creada = await tx.solicitudPaquete.create({
        data: {
          tenantId: s.tenant.id,
          socioId,
          paqueteId: paquete.id,
          llave: dto.llave,
          nombrePaquete: paquete.nombre,
          precio: paquete.precio,
          clases: paquete.clases,
          vigenciaDias: paquete.vigenciaDias,
          pendienteDe: socioId,
          // Cambiar de paquete no alarga el plazo.
          diaSolicitud: pendiente ? aDate(aFecha(pendiente.diaSolicitud)) : aDate(hoy),
          ultimoDia: pendiente
            ? aDate(aFecha(pendiente.ultimoDia))
            : aDate(ultimoDiaDeSolicitud(hoy)),
        },
      });
      return aSolicitud(creada);
    });
  }

  /** El socio solo alcanza las suyas (404 si no). Cancelar dos veces no falla. */
  async cancelarSolicitud(s: SesionDeSocio, id: string) {
    return this.db(s.tenant.id).$transaction(async (tx) => {
      await bloquearSocio(tx, s.tenant.id, s.socio.id);
      const solicitud = await tx.solicitudPaquete.findFirst({
        where: { id, socioId: s.socio.id },
      });
      if (!solicitud) throw new NotFoundException(MSG_SOLICITUD_NO_ENCONTRADA);
      if (solicitud.estado === 'CONFIRMADA')
        throw conflicto(
          'SOLICITUD_CONFIRMADA',
          'Recepción ya confirmó tu pago: tu paquete está en «Mi paquete».',
        );
      if (estaViva(solicitud, new Date()))
        await tx.solicitudPaquete.update({
          where: { id },
          data: {
            estado: 'CANCELADA',
            pendienteDe: null,
            resueltaAt: new Date(),
            resueltaPorId: s.socio.id,
            resueltaPorOrigen: 'SOCIO',
          },
        });
      return { ok: true };
    });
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
    const { reservacion, reutilizada } = await paraSocio(
      () => this.dondeComprar(s),
      () =>
        reservarEnNucleo(this.db(s.tenant.id), autorDe(s), {
          socioId: s.socio.id,
          claseId,
          llave,
        }),
    );
    return { id: reservacion.id, reutilizada };
  }

  async cancelar(s: SesionDeSocio, id: string) {
    const { devuelta } = await paraSocio(
      () => this.dondeComprar(s),
      () => cancelarEnNucleo(this.db(s.tenant.id), autorDe(s), id, {}),
    );
    return { id, devuelta };
  }
}
