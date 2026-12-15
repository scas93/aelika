import { Module } from '@nestjs/common';
import { TenantController } from './tenant.controller';
import { TenantNegocioController } from './tenant-negocio.controller';
import { TenantService } from './tenant.service';
import { TenantMarcaController } from './tenant-marca.controller';
import { TenantVentaController } from './tenant-venta.controller';
import { TenantVentaService } from './tenant-venta.service';
import { TenantCobroController } from './tenant-cobro.controller';
import { TenantCobroService } from './tenant-cobro.service';
import { TenantMarcaService } from './tenant-marca.service';
import { R2StorageService } from '../common/r2-storage.service';
import { StripeModule } from '../stripe/stripe.module';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { TenantAvisosController } from './tenant-avisos.controller';
import { TenantAvisosService } from './tenant-avisos.service';
import { TenantPublicacionController } from './tenant-publicacion.controller';
import { TenantPublicacionService } from './tenant-publicacion.service';
import { CorreoCuentaService } from '../correos/correo-cuenta.service';

@Module({
  imports: [StripeModule, NotificacionesModule],
  controllers: [
    TenantController,
    TenantNegocioController,
    TenantMarcaController,
    TenantVentaController,
    TenantCobroController,
    TenantAvisosController,
    TenantPublicacionController,
  ],
  providers: [
    TenantService,
    TenantMarcaService,
    TenantVentaService,
    TenantCobroService,
    TenantAvisosService,
    TenantPublicacionService,
    CorreoCuentaService,
    R2StorageService,
  ],
})
export class TenantModule {}
