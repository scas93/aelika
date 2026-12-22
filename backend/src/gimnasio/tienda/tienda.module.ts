import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CODIGOS_STORE, RedisCodigosStore } from '../../portal/codigos-store';
import { EnviarCodigoAccesoService } from '../../portal/enviar-codigo-acceso.service';
import { EstadoEnvioCodigoService } from '../../portal/estado-envio-codigo.service';
import { PagosGimnasioModule } from '../pagos-gimnasio.module';
import { AccesoSocioService } from './acceso-socio.service';
import {
  SocioGimnasioController,
  TiendaGimnasioController,
} from './tienda.controller';
import { TiendaGimnasioGuard } from './tienda.guard';
import { TiendaGimnasioService } from './tienda.service';

/** Tienda pública del gimnasio. Reutiliza las piezas de envío del portal sin tocar su acceso. */
@Module({
  imports: [PagosGimnasioModule],
  controllers: [TiendaGimnasioController, SocioGimnasioController],
  providers: [
    AccesoSocioService,
    TiendaGimnasioService,
    TiendaGimnasioGuard,
    EnviarCodigoAccesoService,
    EstadoEnvioCodigoService,
    {
      provide: CODIGOS_STORE,
      useFactory: (config: ConfigService) =>
        new RedisCodigosStore(config.getOrThrow<string>('REDIS_URL')),
      inject: [ConfigService],
    },
  ],
})
export class TiendaGimnasioModule {}
