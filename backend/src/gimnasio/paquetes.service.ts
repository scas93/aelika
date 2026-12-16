import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import type { PaqueteModel } from '../../generated/prisma/models/Paquete';
import { OrdenPaquetesDto, PaqueteDto } from './dto/paquete.dto';

const PRISMA_UNIQUE = 'P2002';
export const MSG_SIN_METODO = 'Elige al menos un método de pago.';
export const MSG_PRUEBA_EFECTIVO =
  'La clase de prueba solo se paga con tarjeta.';
export const MSG_PRUEBA_CLASES = 'La clase de prueba es de 1 clase.';
export const MSG_PRUEBA_LIMITE = 'La clase de prueba es una por persona.';
export const MSG_PRUEBA_DUPLICADA =
  'Ya tienes una clase de prueba. Edita la que existe.';

export const aPaquete = (p: PaqueteModel) => ({
  id: p.id,
  nombre: p.nombre,
  clases: p.clases,
  vigenciaDias: p.vigenciaDias,
  precio: p.precio.toFixed(2),
  aceptaTarjeta: p.aceptaTarjeta,
  aceptaEfectivo: p.aceptaEfectivo,
  limitePorPersona: p.limitePorPersona,
  visible: p.visible,
  masElegido: p.masElegido,
  esPrueba: p.esPrueba,
});

/** Reglas que la forma del DTO no cubre. La clase de prueba tiene tres condiciones fijas: 1 clase, solo tarjeta, una por persona. */
function datosValidados(dto: PaqueteDto, esPrueba: boolean) {
  if (!dto.aceptaTarjeta && !dto.aceptaEfectivo)
    throw new BadRequestException(MSG_SIN_METODO);
  if (esPrueba) {
    if (dto.aceptaEfectivo) throw new BadRequestException(MSG_PRUEBA_EFECTIVO);
    if (dto.clases !== 1) throw new BadRequestException(MSG_PRUEBA_CLASES);
    if (dto.limitePorPersona !== 1)
      throw new BadRequestException(MSG_PRUEBA_LIMITE);
  }
  return {
    nombre: dto.nombre,
    clases: dto.clases ?? null,
    precio: dto.precio,
    aceptaTarjeta: dto.aceptaTarjeta,
    aceptaEfectivo: dto.aceptaEfectivo,
    limitePorPersona: dto.limitePorPersona ?? null,
    visible: dto.visible,
    masElegido: dto.masElegido,
  };
}

@Injectable()
export class PaquetesService {
  constructor(private readonly tenantPrisma: TenantPrismaService) {}

  async listar() {
    const filas = await this.tenantPrisma.client.paquete.findMany({
      orderBy: [{ orden: 'asc' }, { createdAt: 'asc' }],
    });
    return filas.map(aPaquete);
  }

  async crear(dto: PaqueteDto) {
    const esPrueba = dto.esPrueba ?? false;
    const datos = datosValidados(dto, esPrueba);
    const db = this.tenantPrisma.client;
    if (
      esPrueba &&
      (await db.paquete.findFirst({
        where: { esPrueba: true },
        select: { id: true },
      }))
    ) {
      throw new ConflictException(MSG_PRUEBA_DUPLICADA);
    }
    return this.guardar(async () =>
      db.$transaction(async (tx) => {
        if (datos.masElegido)
          await tx.paquete.updateMany({
            where: { masElegido: true },
            data: { masElegido: false },
          });
        const ultimo = await tx.paquete.aggregate({ _max: { orden: true } });
        // tenantId lo inyecta la extensión (ver TenantPrismaService).
        return tx.paquete.create({
          data: {
            ...datos,
            esPrueba,
            orden: (ultimo._max.orden ?? 0) + 1,
          } as never,
        });
      }),
    );
  }

  async editar(id: string, dto: PaqueteDto) {
    const db = this.tenantPrisma.client;
    const actual = await db.paquete.findFirst({ where: { id } });
    if (!actual) throw new NotFoundException('Paquete no encontrado');
    if (dto.esPrueba !== undefined && dto.esPrueba !== actual.esPrueba) {
      throw new BadRequestException(
        'Un paquete no puede dejar de ser, ni volverse, la clase de prueba.',
      );
    }
    const datos = datosValidados(dto, actual.esPrueba);
    return this.guardar(async () =>
      db.$transaction(async (tx) => {
        if (datos.masElegido) {
          await tx.paquete.updateMany({
            where: { masElegido: true, id: { not: id } },
            data: { masElegido: false },
          });
        }
        return tx.paquete.update({ where: { id }, data: datos });
      }),
    );
  }

  async ordenar(dto: OrdenPaquetesDto) {
    const db = this.tenantPrisma.client;
    const propios = await db.paquete.findMany({ select: { id: true } });
    const ids = new Set(propios.map((p) => p.id));
    if (dto.ids.some((id) => !ids.has(id)))
      throw new NotFoundException('Paquete no encontrado');
    if (dto.ids.length !== ids.size)
      throw new ConflictException(
        'La lista de paquetes cambió. Vuelve a cargar la página.',
      );
    await db.$transaction(async (tx) => {
      for (const [i, id] of dto.ids.entries())
        await tx.paquete.update({ where: { id }, data: { orden: i + 1 } });
    });
    return this.listar();
  }

  /** Dos altas a la vez chocan con los índices únicos parciales: 409, no 500. */
  private async guardar(accion: () => Promise<PaqueteModel>) {
    try {
      return aPaquete(await accion());
    } catch (e) {
      if ((e as { code?: string }).code === PRISMA_UNIQUE) {
        throw new ConflictException(
          'Otra persona cambió los paquetes. Vuelve a cargar la página e intenta de nuevo.',
        );
      }
      throw e;
    }
  }
}
