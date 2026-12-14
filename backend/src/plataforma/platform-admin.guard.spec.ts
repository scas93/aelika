import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { PlatformAdminGuard } from './platform-admin.guard';

const LLAVE = 'a'.repeat(48);

function guard(llave: string | undefined) {
  return new PlatformAdminGuard({ get: () => llave } as never);
}
function ctx(header?: string) {
  return { switchToHttp: () => ({ getRequest: () => ({ header: () => header }) }) } as unknown as ExecutionContext;
}

describe('PlatformAdminGuard (acceso del operador de la plataforma)', () => {
  it('con la llave correcta deja pasar', () => {
    expect(guard(LLAVE).canActivate(ctx(LLAVE))).toBe(true);
  });

  it('sin llave en la petición o con una incorrecta: 401', () => {
    expect(() => guard(LLAVE).canActivate(ctx())).toThrow(UnauthorizedException);
    expect(() => guard(LLAVE).canActivate(ctx('b'.repeat(48)))).toThrow(UnauthorizedException);
  });

  it('sin PLATFORM_ADMIN_KEY configurada las rutas no existen (404), aunque se mande cualquier cosa', () => {
    expect(() => guard(undefined).canActivate(ctx('lo-que-sea'))).toThrow(NotFoundException);
    expect(() => guard('').canActivate(ctx(''))).toThrow(NotFoundException);
  });

  it('una llave demasiado corta se trata como no configurada', () => {
    expect(() => guard('corta').canActivate(ctx('corta'))).toThrow(NotFoundException);
  });
});
