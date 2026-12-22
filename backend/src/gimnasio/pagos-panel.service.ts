import { BadRequestException, Injectable } from '@nestjs/common';
import {
  fechaEnMexico,
  instanteEnMexico,
  sumarDiasFecha,
} from '../common/horario';
import { PrismaService } from '../prisma/prisma.service';
import { acotarATenant } from '../prisma/tenant-prisma.service';
import {
  accionDeCobro,
  devueltoDe,
  estadoDeCobro,
  totales,
  type AccionPago,
  type EstadoPagoPanel,
} from './pagos-panel';
import { MENSAJE_POR_MOTIVO } from './pagos-gimnasio';
import { aCobro } from './reembolsos-gimnasio.service';

export const FILAS_POR_PAGINA = 50;
const DIAS_MAXIMOS = 370;

export interface FiltrosDePagos {
  canal: 'EN_LINEA' | 'RECEPCION';
  desde?: string;
  hasta?: string;
  estado?: EstadoPagoPanel;
  q?: string;
  pagina?: number;
}

export interface FilaDePago {
  /** En línea: el id del pago. En recepción: el de la compra. */
  id: string;
  socio: { id: string; nombre: string; telefono: string };
  paquete: string;
  monto: string;
  reembolsado: string;
  fecha: string;
  hora: string;
  estado: EstadoPagoPanel;
  metodo: 'TARJETA' | 'EFECTIVO';
  confirmadaPor: string | null;
  compraId: string | null;
  paqueteActivo: boolean;
  accion: AccionPago;
  /** Quién, cuándo y por qué, y lo que haya que saber. */
  notas: string[];
  aviso: string | null;
}

const accionDeEfectivo = (estado: string): AccionPago =>
  estado === 'CONFIRMADA' ? 'ANULAR' : null;

const diaLargo = (d: Date) =>
  new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);

const hora = (d: Date) =>
  new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);

export const AVISO_FUERA = 'El paquete sigue activo; anúlalo si corresponde.';

/** «Pagos»: todo el dinero que entra al gimnasio (tarjeta y recepción). Solo Gerente y Dueño (lo aplica el controlador). */
@Injectable()
export class PagosPanelService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(tenantId: string, f: FiltrosDePagos, ahora = new Date()) {
    const hoy = fechaEnMexico(ahora);
    const hasta = f.hasta ?? hoy;
    const desde = f.desde ?? `${hasta.slice(0, 7)}-01`;
    if (desde > hasta)
      throw new BadRequestException(
        'La fecha inicial no puede ser posterior a la final.',
      );
    if (sumarDiasFecha(desde, DIAS_MAXIMOS) < hasta)
      throw new BadRequestException('Elige un periodo de un año como máximo.');
    const rango = {
      gte: instanteEnMexico(desde, '00:00'),
      lt: instanteEnMexico(sumarDiasFecha(hasta, 1), '00:00'),
    };
    const todas =
      f.canal === 'EN_LINEA'
        ? await this.enLinea(tenantId, rango)
        : await this.enRecepcion(tenantId, rango);

    const q = f.q?.trim().toLowerCase();
    const digitos = q?.replace(/\D/g, '');
    const filtradas = todas.filter(
      (r) =>
        (!f.estado || r.estado === f.estado) &&
        (!q ||
          r.socio.nombre.toLowerCase().includes(q) ||
          (!!digitos && r.socio.telefono.includes(digitos))),
    );
    const pagina = Math.max(1, f.pagina ?? 1);
    return {
      desde,
      hasta,
      pagina,
      porPagina: FILAS_POR_PAGINA,
      total: filtradas.length,
      totales: totales(
        filtradas.map((r) => ({
          estado: r.estado,
          monto: Number(r.monto),
          reembolsado: Number(r.reembolsado),
          perdido: r.perdido,
        })),
      ),
      filas: filtradas
        .slice((pagina - 1) * FILAS_POR_PAGINA, pagina * FILAS_POR_PAGINA)
        .map(({ id, socio, ...r }): FilaDePago => {
          const fila: FilaDePago & { perdido?: number } = { id, socio, ...r };
          delete fila.perdido;
          return fila;
        }),
    };
  }

  private async nombresDe(tenantId: string, ids: (string | null)[]) {
    const unicos = [...new Set(ids.filter((x): x is string => !!x))];
    const usuarios = unicos.length
      ? await this.prisma.user.findMany({
          where: { tenantId, id: { in: unicos } },
          select: { id: true, nombre: true },
        })
      : [];
    return new Map(usuarios.map((u) => [u.id, u.nombre]));
  }

  private async enLinea(tenantId: string, rango: { gte: Date; lt: Date }) {
    // Los intentos cancelados o sin pagar no son dinero: no se muestran.
    const intentos = await acotarATenant(
      this.prisma,
      tenantId,
    ).intentoPagoPaquete.findMany({
      where: {
        estado: { in: ['PAGADO', 'REEMBOLSO_PENDIENTE', 'REEMBOLSADO'] },
        pagadoAt: rango,
      },
      include: {
        socio: { select: { id: true, nombre: true, telefono: true } },
        compra: {
          select: {
            estado: true,
            cerradaAt: true,
            cerradaPorId: true,
            motivo: true,
          },
        },
      },
      orderBy: [{ pagadoAt: 'desc' }, { id: 'desc' }],
    });
    const nombres = await this.nombresDe(
      tenantId,
      intentos.flatMap((i) => [
        i.reembolsoSolicitadoPorId,
        i.compra?.cerradaPorId ?? null,
      ]),
    );
    return intentos.map((i) => {
      const cobro = aCobro(i);
      const estado = estadoDeCobro(cobro);
      const paqueteActivo = i.compra?.estado === 'CONFIRMADA';
      const { reembolsado, perdido } = devueltoDe(cobro);
      const notas: string[] = [];
      if (!i.compraId && i.mensajeReembolso)
        notas.push(
          `Reembolso automático. ${MENSAJE_POR_MOTIVO[i.motivoReembolso as keyof typeof MENSAJE_POR_MOTIVO] ?? i.mensajeReembolso}`,
        );
      if (i.reembolsoSolicitadoPorId) {
        // Si el dinero salió por otro lado, desde aquí solo se anuló el paquete: cuenta cuándo se anuló.
        const soloAnulo =
          estado === 'REEMBOLSADO_FUERA' || estado === 'DISPUTA_PERDIDA';
        const cuando = soloAnulo
          ? (i.compra?.cerradaAt ?? null)
          : (i.reembolsadoAt ?? i.reembolsoSolicitadoAt);
        const verbo =
          estado === 'EN_REEMBOLSO'
            ? 'Pidió el reembolso'
            : soloAnulo
              ? 'Anuló'
              : 'Reembolsó';
        notas.push(
          `${verbo} ${nombres.get(i.reembolsoSolicitadoPorId) ?? 'alguien del equipo'}${cuando ? ` el ${diaLargo(cuando)} a las ${hora(cuando)}` : ''}: ${i.reembolsoMotivo}`,
        );
      }
      if (estado === 'REEMBOLSADO_FUERA')
        notas.push('El reembolso se hizo directamente en Stripe.');
      if (i.disputaEstado === 'GANADA')
        notas.push('Hubo una disputa y se ganó.');
      if (estado === 'DISPUTA_PERDIDA')
        notas.push('La disputa se perdió: el dinero volvió al cliente.');
      if (i.reembolsoError && i.estado === 'PAGADO')
        notas.push(i.reembolsoError);
      return {
        id: i.id,
        socio: i.socio,
        paquete: i.nombrePaquete,
        monto: i.precio.toFixed(2),
        reembolsado: reembolsado.toFixed(2),
        perdido,
        fecha: fechaEnMexico(i.pagadoAt!),
        hora: hora(i.pagadoAt!),
        estado,
        metodo: 'TARJETA' as const,
        confirmadaPor: null,
        compraId: i.compraId,
        paqueteActivo,
        accion: accionDeCobro(cobro, paqueteActivo),
        notas,
        aviso:
          paqueteActivo && i.estado === 'PAGADO' && i.reembolsoExternoAt
            ? AVISO_FUERA
            : paqueteActivo && estado === 'DISPUTA_PERDIDA'
              ? 'El paquete sigue activo; anúlalo si corresponde.'
              : null,
      };
    });
  }

  private async enRecepcion(tenantId: string, rango: { gte: Date; lt: Date }) {
    const compras = await acotarATenant(
      this.prisma,
      tenantId,
    ).compraPaquete.findMany({
      where: { origen: 'RECEPCION', confirmadaAt: rango },
      include: {
        socio: { select: { id: true, nombre: true, telefono: true } },
      },
      orderBy: [{ confirmadaAt: 'desc' }, { id: 'desc' }],
    });
    const nombres = await this.nombresDe(
      tenantId,
      compras.flatMap((c) => [c.confirmadaPorId, c.cerradaPorId]),
    );
    return compras.map((c) => {
      const estado: EstadoPagoPanel =
        c.estado === 'ANULADA'
          ? 'ANULADO'
          : c.estado === 'DESHECHA'
            ? 'DESHECHO'
            : 'PAGADO';
      const notas: string[] = [];
      if (c.cerradaAt)
        notas.push(
          `${c.estado === 'ANULADA' ? 'Anuló' : 'Deshizo'} ${nombres.get(c.cerradaPorId ?? '') ?? 'alguien del equipo'} el ${diaLargo(c.cerradaAt)} a las ${hora(c.cerradaAt)}: ${c.motivo}`,
        );
      return {
        id: c.id,
        socio: c.socio,
        paquete: c.nombrePaquete,
        monto: c.precio.toFixed(2),
        reembolsado: (c.estado === 'ANULADA' ? Number(c.precio) : 0).toFixed(2),
        perdido: 0,
        fecha: fechaEnMexico(c.confirmadaAt),
        hora: hora(c.confirmadaAt),
        estado,
        metodo: 'EFECTIVO' as const,
        confirmadaPor: nombres.get(c.confirmadaPorId) ?? null,
        compraId: c.id,
        paqueteActivo: c.estado === 'CONFIRMADA',
        accion: accionDeEfectivo(c.estado),
        notas,
        aviso: null,
      };
    });
  }
}
