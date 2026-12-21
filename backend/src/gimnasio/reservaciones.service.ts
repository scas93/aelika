import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { fechaEnMexico } from '../common/horario';
import { ClasesService } from './clases.service';
import { DIAS_DE_VENTANA, ultimoDiaReservable } from './reservas';
import {
  cancelarEnNucleo,
  reservacionesDelSocio,
  reservarEnNucleo,
  MSG_MOTIVO,
  MSG_SOLO_GERENTE,
  type AutorReserva,
} from './reservaciones-nucleo';
import { CancelarReservacionDto, ReservarDto } from './dto/reservacion.dto';

export * from './reservaciones-nucleo';

const delPanel = (user: JwtPayload): AutorReserva => ({
  tenantId: user.tenantId,
  id: user.sub,
  origen: 'PANEL',
});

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

  async reservar(user: JwtPayload, dto: ReservarDto) {
    return reservarEnNucleo(this.tenantPrisma.client, delPanel(user), dto);
  }

  /** Devolver una clase cancelada tarde es de Gerente y Dueño, con motivo. */
  async cancelar(user: JwtPayload, id: string, dto: CancelarReservacionDto) {
    if (dto.devolver) {
      if (user.rol !== 'GERENTE' && user.rol !== 'DUENO')
        throw new ForbiddenException(MSG_SOLO_GERENTE);
      if (!dto.motivo?.trim()) throw new BadRequestException(MSG_MOTIVO);
    }
    return cancelarEnNucleo(this.tenantPrisma.client, delPanel(user), id, dto);
  }

  /** Las reservaciones de un socio para su ficha: primero las próximas. */
  delSocio(
    tx: Pick<Prisma.TransactionClient, 'reservacion'>,
    socioId: string,
    ahora: Date,
    horas: number,
  ) {
    return reservacionesDelSocio(tx, socioId, ahora, horas);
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
}
