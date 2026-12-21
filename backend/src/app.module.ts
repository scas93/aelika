import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { CategoriesModule } from './categories/categories.module';
import { ProductsModule } from './products/products.module';
import { UsersModule } from './users/users.module';
import { PromotionsModule } from './promotions/promotions.module';
import { PublicModule } from './public/public.module';
import { OrdersModule } from './orders/orders.module';
import { TenantModule } from './tenant/tenant.module';
import { InternalModule } from './internal/internal.module';
import { PuntosEnvioModule } from './puntos-envio/puntos-envio.module';
import { DiasSinEntregaModule } from './dias-sin-entrega/dias-sin-entrega.module';
import { ModifierGroupsModule } from './modifier-groups/modifier-groups.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { PaymentsModule } from './payments/payments.module';
import { PedidosB2bModule } from './pedidos-b2b/pedidos-b2b.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';
import { ClientesModule } from './clientes/clientes.module';
import { ClientesB2bModule } from './clientes-b2b/clientes-b2b.module';
import { NotificacionesReglasModule } from './notificaciones-reglas/notificaciones-reglas.module';
import { AelikaScanLiteModule } from './aelika-scan/lite/aelika-scan-lite.module';
import { LealtadModule } from './lealtad/lealtad.module';
import { PortalModule } from './portal/portal.module';
import { AdopcionModule } from './adopcion/adopcion.module';
import { ReservasModule } from './reservas/reservas.module';
import { EntregaConfirmadaModule } from './entrega-confirmada/entrega-confirmada.module';
import { ResumenSemanalModule } from './resumen-semanal/resumen-semanal.module';
import { MonitoreoModule } from './monitoreo/monitoreo.module';

import { TiendaGimnasioModule } from './gimnasio/tienda/tienda.module';
import { GimnasioModule } from './gimnasio/gimnasio.module';
import { PlataformaModule } from './plataforma/plataforma.module';
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    CategoriesModule,
    ProductsModule,
    UsersModule,
    PromotionsModule,
    PublicModule,
    OrdersModule,
    TenantModule,
    PlataformaModule,
    InternalModule,
    PuntosEnvioModule,
    DiasSinEntregaModule,
    ModifierGroupsModule,
    WebhooksModule,
    PaymentsModule,
    PedidosB2bModule,
    NotificacionesModule,
    ClientesModule,
    ClientesB2bModule,
    NotificacionesReglasModule,
    AelikaScanLiteModule,
    LealtadModule,
    PortalModule,
    AdopcionModule,
    ReservasModule,
    ResumenSemanalModule,
    EntregaConfirmadaModule,
    MonitoreoModule,
    GimnasioModule,
    TiendaGimnasioModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
