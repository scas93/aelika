import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { secretoAlta } from './alta.service';

export type PeticionAlta = Request & { cuentaAltaId: string };

/** Solo el token del alta (cuenta verificada sin negocio). */
@Injectable()
export class AltaGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<PeticionAlta>();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    try {
      const payload = this.jwt.verify<{ sub: string; tipo: string }>(
        token ?? '',
        { secret: secretoAlta(this.config) },
      );
      if (payload.tipo !== 'ALTA') throw new Error('tipo');
      req.cuentaAltaId = payload.sub;
      return true;
    } catch {
      throw new UnauthorizedException(
        'Inicia sesión para continuar tu registro.',
      );
    }
  }
}
