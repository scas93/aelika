import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { mensajeSeguro } from '../monitoreo/limpiar';
import { reportar } from '../monitoreo/monitoreo';
import { cierrePendiente } from './lista';
import { bloquearFilasDeClase } from './liquidacion';
import { cerrarListaEnTx } from './lista.service';

/**
 * Guarda el cierre de las listas cuyo corte (3 am, hora de CDMX) ya pasó. La regla es «toda lista abierta cuyo corte ya pasó se
 * cierra», no «correr a las 3:00»: si el servidor estuvo caído, el siguiente ciclo (o el arranque) las cierra. La verdad de si una
 * lista está cerrada se calcula al leer (`lista.ts`); esto solo la guarda. Solo negocios de gimnasio; una transacción por clase,
 * y una que falle no frena a las demás. Con dos instancias a la vez, el candado de la fila de la clase y la revisión dentro de la
 * transacción evitan duplicar el cierre.
 */
@Injectable()
export class CierreListasService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CierreListasService.name);

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    void this.correr('arranque');
  }

  @Cron(CronExpression.EVERY_HOUR)
  async cadaHora() {
    await this.correr('hora');
  }

  private async correr(origen: string) {
    try {
      const r = await this.cerrarVencidas();
      if (r.cerradas > 0 || r.fallidas > 0)
        this.logger.log(
          `Cierre de listas (${origen}): ${r.cerradas} cerrada(s), ${r.fallidas} con error`,
        );
    } catch (error) {
      this.logger.error(`Cierre de listas (${origen}) falló: ${mensajeSeguro(error)}`);
      reportar(error, { paso: 'api', clave: 'cierre de listas del gimnasio' });
    }
  }

  async cerrarVencidas(ahora = new Date()) {
    // Con margen: ninguna lista vence antes de 24 h tras la clase; las abiertas más viejas son pocas.
    const candidatas = await this.prisma.clase.findMany({
      where: {
        canceladaAt: null,
        listaCerradaAt: null,
        inicio: { lt: ahora },
        tenant: { tipoStorefront: 'GIMNASIO' },
      },
      select: {
        id: true,
        tenantId: true,
        inicio: true,
        canceladaAt: true,
        listaCerradaAt: true,
        listaReabiertaAt: true,
      },
    });
    let cerradas = 0;
    let fallidas = 0;
    for (const c of candidatas) {
      if (!cierrePendiente(c, ahora)) continue;
      try {
        const cerro = await this.prisma.$transaction(async (tx) => {
          await bloquearFilasDeClase(tx, c.tenantId, [c.id]);
          const actual = await tx.clase.findFirst({
            where: { id: c.id, tenantId: c.tenantId },
          });
          // Otra instancia (o una persona) pudo cerrarla o reabrirla mientras esperábamos el candado.
          if (!actual || !cierrePendiente(actual, ahora)) return false;
          await cerrarListaEnTx(tx, c.id, 'SISTEMA', null, ahora);
          return true;
        });
        if (cerro) cerradas++;
      } catch (error) {
        fallidas++;
        this.logger.error(`No se pudo cerrar la lista ${c.id}: ${mensajeSeguro(error)}`);
        reportar(error, {
          paso: 'api',
          negocio: c.tenantId,
          clave: 'cierre de lista del gimnasio',
        });
      }
    }
    return { cerradas, fallidas };
  }
}
