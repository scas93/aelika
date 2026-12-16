// @nestjs/schedule es solo ESM y el jest unitario no lo transpila; aquí basta con sus decoradores vacíos.
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: { EVERY_HOUR: '0 * * * *' },
}));

import type { ExecutionContext } from '@nestjs/common';
import {
  EstadoCuenta,
  EstadoTienda,
  TipoStorefront,
} from '../../generated/prisma/enums';
import * as monitoreo from '../monitoreo/monitoreo';
import { RevisionCobrosService } from '../monitoreo/revision-cobros.service';
import { canalDeNegocio } from '../clientes/cliente-b2b';
import { exigirCanalPermitido } from '../notificaciones/notificacion-reglas-negocio';
import { estadoCuentaInicial } from '../plataforma/cuenta';
import { buildStorefrontUrl } from './storefront-url';
import { estadoInicialTienda } from './tienda-estado';
import {
  SOLO_SOPORTADOS,
  TIPOS_COMERCIO,
  esTipoSoportado,
} from './tipo-negocio';
import {
  TipoNegocioPanelGuard,
  TipoNegocioPublicGuard,
  TipoNegocioRutaGuard,
} from './tipo-negocio.guard';

const GIM = TipoStorefront.GIMNASIO;
const reportar = jest
  .spyOn(monitoreo, 'reportar')
  .mockImplementation(() => undefined);
beforeEach(() => reportar.mockClear());

const prismaCon = (tipoStorefront: TipoStorefront) => {
  const findUnique = jest.fn(() =>
    Promise.resolve({ slug: 'gimnasio-prueba', tipoStorefront }),
  );
  return { prisma: { tenant: { findUnique } } as never, findUnique };
};
const contexto = (peticion: Record<string, unknown>) =>
  ({
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({
      getRequest: () => ({ method: 'GET', route: { path: '/x' }, ...peticion }),
    }),
  }) as unknown as ExecutionContext;
/** `publica` y `admite` son lo que el guard leería de los decoradores de la ruta. */
const reflector = ({
  publica = false,
  admite,
}: { publica?: boolean; admite?: TipoStorefront[] } = {}) =>
  ({
    getAllAndOverride: (llave: string) =>
      llave === 'tipos_de_ruta' ? admite : publica,
  }) as never;
const conSesion = contexto({ user: { tenantId: 't1' } });

describe('tipo gimnasio', () => {
  it('es conocido pero no es de comercio', () => {
    expect(esTipoSoportado(GIM)).toBe(true);
    expect(TIPOS_COMERCIO).not.toContain(GIM);
    expect(SOLO_SOPORTADOS.tenant.tipoStorefront.in).not.toContain(GIM);
  });

  it('el guard global cierra por omisión y abre solo las rutas que lo admiten', async () => {
    const { prisma } = prismaCon(GIM);
    await expect(
      new TipoNegocioRutaGuard(reflector(), prisma).canActivate(conSesion),
    ).rejects.toMatchObject({
      response: { code: 'TIPO_NEGOCIO_NO_SOPORTADO' },
    });
    await expect(
      new TipoNegocioRutaGuard(
        reflector({ admite: [GIM] }),
        prisma,
      ).canActivate(conSesion),
    ).resolves.toBe(true);
    expect(reportar).not.toHaveBeenCalled();
  });

  it.each(TIPOS_COMERCIO)(
    'el guard global no cambia nada a %s',
    async (tipo) => {
      await expect(
        new TipoNegocioRutaGuard(
          reflector(),
          prismaCon(tipo).prisma,
        ).canActivate(conSesion),
      ).resolves.toBe(true);
    },
  );

  it('el guard global no consulta la base en rutas públicas', async () => {
    const { prisma, findUnique } = prismaCon(GIM);
    await expect(
      new TipoNegocioRutaGuard(
        reflector({ publica: true }),
        prisma,
      ).canActivate(conSesion),
    ).resolves.toBe(true);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('los guards de comercio lo rechazan sin reportarlo como anomalía', async () => {
    await expect(
      new TipoNegocioPanelGuard(prismaCon(GIM).prisma).canActivate(conSesion),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      new TipoNegocioPublicGuard(prismaCon(GIM).prisma).canActivate(
        contexto({ params: { slug: 'gimnasio-prueba' } }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(reportar).not.toHaveBeenCalled();
  });

  it('las funciones de comercio lo rechazan; los estados iniciales son propios', () => {
    const config = { get: () => undefined } as never;
    expect(() => canalDeNegocio(GIM)).toThrow();
    expect(() => buildStorefrontUrl(config, 'gimnasio-prueba', GIM)).toThrow();
    expect(() => exigirCanalPermitido(GIM, 'CORREO')).toThrow();
    expect(estadoInicialTienda(GIM)).toBe(EstadoTienda.BORRADOR);
    expect(estadoCuentaInicial(GIM)).toBe(EstadoCuenta.ACTIVA);
    expect(reportar).not.toHaveBeenCalled();
  });

  it('la revisión de cobros no reporta nada por haber un gimnasio si no tiene cobros', async () => {
    const stripe = { client: { paymentIntents: { list: () => [] } } } as never;
    await expect(
      new RevisionCobrosService(prismaCon(GIM).prisma, stripe).revisar(),
    ).resolves.toEqual({ revisados: 0, sinConfirmar: 0 });
    expect(reportar).not.toHaveBeenCalled();
  });
});
