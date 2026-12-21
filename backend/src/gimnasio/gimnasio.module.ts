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
  ListaController,
  SociosController,
  SolicitudesController,
} from './recepcion.controller';
import { SociosService } from './socios.service';
import { ComprasService } from './compras.service';
import { ReservacionesService } from './reservaciones.service';
import { ListaService } from './lista.service';
import { CierreListasService } from './cierre-listas.service';
import { SolicitudesService } from './solicitudes.service';

@Module({
  controllers: [
    HoyController,
    PaquetesController,
    DisciplinasController,
    ClasesController,
    AjustesGimnasioController,
    SociosController,
    ComprasController,
    SolicitudesController,
    PaquetesVendiblesController,
    ReservacionesController,
    ListaController,
  ],
  providers: [
    PaquetesService,
    DisciplinasService,
    ClasesService,
    SociosService,
    ComprasService,
    SolicitudesService,
    ReservacionesService,
    ListaService,
    CierreListasService,
    SoloGimnasioGuard,
  ],
})
export class GimnasioModule {}
