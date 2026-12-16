import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { RegistroService } from './registro.service';
import { AltaService } from './alta.service';
import { AltaGuard } from './alta.guard';
import { TipoNegocioRutaGuard } from '../common/tipo-negocio.guard';
import { LimitesService } from './limites.service';
import { CorreoCuentaService } from '../correos/correo-cuenta.service';
import { CorreoProvider } from '../notificaciones/providers/correo.provider';
import { CODIGOS_STORE, RedisCodigosStore } from '../portal/codigos-store';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: (config.get<string>('JWT_EXPIRES_IN') ??
            '7d') as `${number}d`,
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    RegistroService,
    AltaService,
    AltaGuard,
    LimitesService,
    CorreoCuentaService,
    CorreoProvider,
    // Mismo almacén efímero en Redis que usa el portal (códigos de un solo uso y contadores).
    {
      provide: CODIGOS_STORE,
      useFactory: (config: ConfigService) => new RedisCodigosStore(config.getOrThrow<string>('REDIS_URL')),
      inject: [ConfigService],
    },
    JwtStrategy,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Entre JWT y roles: un gimnasio recibe «tipo no habilitado» en cualquier ruta que no lo admita, sea cual sea su rol.
    { provide: APP_GUARD, useClass: TipoNegocioRutaGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
