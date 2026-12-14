import { CanActivate, ExecutionContext, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import type { Request } from 'express';

/** Una llave más corta se considera mal configurada: el acceso del operador queda apagado en vez de protegido con algo adivinable. */
export const LARGO_MINIMO_LLAVE_PLATAFORMA = 24;

/**
 * Acceso del operador de la plataforma (Santiago) a `/platform/*`. Ningún usuario de negocio lo es: los roles (DUENO, GERENTE,
 * OPERADOR) siempre pertenecen a un tenant, y el registro es abierto, así que un correo «de admin» no sería de fiar. Se usa una
 * llave de plataforma (`PLATFORM_ADMIN_KEY`, header `X-Platform-Key`), mismo patrón que BotAuthGuard y el secreto del webhook de
 * Telegram pero global, no por negocio. Sin la variable (o con una llave corta) las rutas responden 404 como si no existieran.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const esperada = this.config.get<string>('PLATFORM_ADMIN_KEY');
    if (!esperada || esperada.length < LARGO_MINIMO_LLAVE_PLATAFORMA) {
      throw new NotFoundException();
    }
    const recibida = context.switchToHttp().getRequest<Request>().header('x-platform-key');
    if (!recibida || !mismaLlave(recibida, esperada)) {
      throw new UnauthorizedException('Llave de plataforma inválida');
    }
    return true;
  }
}

/** Comparación en tiempo constante (sobre el hash, para no depender del largo). */
function mismaLlave(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}
