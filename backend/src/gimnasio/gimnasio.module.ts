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
import { PagosPanelService } from './pagos-panel.service';
import { ReservacionesService } from './reservaciones.service';
import { ListaService } from './lista.service';
import { CierreListasService } from './cierre-listas.service';
import { SolicitudesService } from './solicitudes.service';
import { PagosGimnasioModule } from './pagos-gimnasio.module';
import { StripeModule } from '../stripe/stripe.module';
import { TenantService } from '../tenant/tenant.service';
import {
  PagosPanelController,
  ReembolsosAutomaticosController,
  StripeGimnasioController,
} from './pagos-panel.controller';

@Module({
  imports: [PagosGimnasioModule, StripeModule],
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
    StripeGimnasioController,
    ReembolsosAutomaticosController,
    PagosPanelController,
  ],
  providers: [
    TenantService,
    PaquetesService,
    DisciplinasService,
    ClasesService,
    SociosService,
    ComprasService,
    PagosPanelService,
    SolicitudesService,
    ReservacionesService,
    ListaService,
    CierreListasService,
    SoloGimnasioGuard,
  ],
})
export class GimnasioModule {}
