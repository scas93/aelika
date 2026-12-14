import { Module } from '@nestjs/common';
import { PlataformaController } from './plataforma.controller';
import { PlataformaService } from './plataforma.service';
import { PlatformAdminGuard } from './platform-admin.guard';
import { AuthModule } from '../auth/auth.module';

// Gestión del operador de la plataforma (`/platform/*`, llave `PLATFORM_ADMIN_KEY`). PrismaService y ConfigService son globales.
@Module({
  imports: [AuthModule],
  controllers: [PlataformaController],
  providers: [PlataformaService, PlatformAdminGuard],
})
export class PlataformaModule {}
