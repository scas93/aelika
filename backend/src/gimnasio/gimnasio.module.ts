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
  SociosController,
} from './recepcion.controller';
import { SociosService } from './socios.service';
import { ComprasService } from './compras.service';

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
  ],
  providers: [
    PaquetesService,
    DisciplinasService,
    ClasesService,
    SociosService,
    ComprasService,
    SoloGimnasioGuard,
  ],
})
export class GimnasioModule {}
