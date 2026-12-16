import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';

export const MSG_DISCIPLINA_EN_USO =
  'Esta disciplina tiene clases. Cámbialas a otra disciplina antes de quitarla.';

@Injectable()
export class DisciplinasService {
  constructor(private readonly tenantPrisma: TenantPrismaService) {}

  /** Con cuántas clases por venir (no canceladas) cuenta cada una. */
  async listar() {
    const db = this.tenantPrisma.client;
    const filas = await db.disciplina.findMany({
      where: { eliminadaAt: null },
      orderBy: { nombre: 'asc' },
    });
    const conteos = await db.clase.groupBy({
      by: ['disciplinaId'],
      where: { canceladaAt: null, inicio: { gt: new Date() } },
      _count: { _all: true },
    });
    const porId = new Map(conteos.map((c) => [c.disciplinaId, c._count._all]));
    return filas.map((d) => ({
      id: d.id,
      nombre: d.nombre,
      clases: porId.get(d.id) ?? 0,
    }));
  }

  async crear(nombre: string) {
    await this.exigirNombreLibre(nombre);
    const d = await this.tenantPrisma.client.disciplina.create({
      data: { nombre } as never,
    });
    return { id: d.id, nombre: d.nombre, clases: 0 };
  }

  async renombrar(id: string, nombre: string) {
    await this.exigir(id);
    await this.exigirNombreLibre(nombre, id);
    await this.tenantPrisma.client.disciplina.update({
      where: { id },
      data: { nombre },
    });
    return { id, nombre };
  }

  /** No se borra la fila: las clases que ya pasaron siguen mostrando su nombre. */
  async quitar(id: string) {
    await this.exigir(id);
    const db = this.tenantPrisma.client;
    const porVenir = await db.clase.count({
      where: {
        disciplinaId: id,
        canceladaAt: null,
        inicio: { gt: new Date() },
      },
    });
    if (porVenir > 0) throw new ConflictException(MSG_DISCIPLINA_EN_USO);
    await db.disciplina.update({
      where: { id },
      data: { eliminadaAt: new Date() },
    });
    return { ok: true };
  }

  private async exigir(id: string) {
    const d = await this.tenantPrisma.client.disciplina.findFirst({
      where: { id, eliminadaAt: null },
    });
    if (!d) throw new NotFoundException('Disciplina no encontrada');
  }

  private async exigirNombreLibre(nombre: string, excepto?: string) {
    const otra = await this.tenantPrisma.client.disciplina.findFirst({
      where: {
        eliminadaAt: null,
        nombre: { equals: nombre, mode: 'insensitive' },
        ...(excepto ? { id: { not: excepto } } : {}),
      },
      select: { id: true },
    });
    if (otra)
      throw new ConflictException('Ya tienes una disciplina con ese nombre.');
  }
}
