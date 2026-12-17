import { Module } from '@nestjs/common';
import {
  AjustesGimnasioController,
  ClasesController,
  DisciplinasController,
  HoyController,
  PaquetesController,
} from './gimnasio.controller';
import { PaquetesService } from './paquetes.service';
import { DisciplinasService } from './disciplinas.service';
import { ClasesService } from './clases.service';
import { SoloGimnasioGuard } from './solo-gimnasio.guard';
import {
  ComprasController,
  PaquetesVendiblesController,
  ReservacionesController,
  SociosController,
} from './recepcion.controller';
import { SociosService } from './socios.service';
import { ComprasService } from './compras.service';
import { ReservacionesService } from './reservaciones.service';

@Module({
  controllers: [
    HoyController,
    PaquetesController,
    DisciplinasController,
    ClasesController,
    AjustesGimnasioController,
    SociosController,
    ComprasController,
    PaquetesVendiblesController,
    ReservacionesController,
  ],
  providers: [
    PaquetesService,
    DisciplinasService,
    ClasesService,
    SociosService,
    ComprasService,
    ReservacionesService,
    SoloGimnasioGuard,
  ],
})
export class GimnasioModule {}
