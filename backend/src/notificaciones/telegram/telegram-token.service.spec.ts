import { ConfigService } from '@nestjs/config';
import { TelegramTokenService } from './telegram-token.service';

const almacen = new Map<string, { valor: string; ttl: number }>();
jest.mock('ioredis', () => ({
  __esModule: true,
  default: class {
    set(llave: string, valor: string, _ex: string, ttl: number) {
      almacen.set(llave, { valor, ttl });
      return Promise.resolve('OK');
    }
    getdel(llave: string) {
      const v = almacen.get(llave)?.valor ?? null;
      almacen.delete(llave);
      return Promise.resolve(v);
    }
    quit() {
      return Promise.resolve();
    }
  },
}));

describe('Token de conexión de Telegram', () => {
  const servicio = new TelegramTokenService({
    getOrThrow: () => 'redis://falso',
  } as unknown as ConfigService);

  it('vence en 15 minutos, sirve una sola vez y devuelve solo al negocio que lo pidió', async () => {
    const a = await servicio.generar('negocio-a');
    const b = await servicio.generar('negocio-b');
    expect(a).not.toBe(b);
    // Telegram admite hasta 64 caracteres en ?start=
    expect(a).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect([...almacen.values()].map((v) => v.ttl)).toEqual([900, 900]);
    expect(await servicio.resolverYConsumir(a)).toBe('negocio-a');
    expect(await servicio.resolverYConsumir(a)).toBeNull();
    expect(await servicio.resolverYConsumir('inventado')).toBeNull();
    expect(await servicio.resolverYConsumir(b)).toBe('negocio-b');
  });
});
