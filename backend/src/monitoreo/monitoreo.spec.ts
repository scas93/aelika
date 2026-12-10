import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import * as Sentry from '@sentry/node';
import { marcarReportado, reiniciarParaPruebas, reportar, sanearEvento } from './monitoreo';
import { MonitoreoExceptionFilter, pasoDeRuta } from './monitoreo.filter';

jest.mock('@sentry/node', () => ({ withScope: jest.fn(), captureException: jest.fn() }));

const withScope = Sentry.withScope as unknown as jest.Mock;

function host(ruta: string, metodo = 'POST'): ArgumentsHost {
  return {
    switchToHttp: () => ({ getRequest: () => ({ method: metodo, route: { path: ruta }, params: { slug: 'mi-negocio' } }) }),
  } as unknown as ArgumentsHost;
}

describe('monitoreo', () => {
  const responder = jest.spyOn(BaseExceptionFilter.prototype, 'catch').mockImplementation(() => undefined);

  beforeEach(() => {
    reiniciarParaPruebas(true);
    withScope.mockReset();
    responder.mockClear();
  });

  it('sin configurar no envía nada', () => {
    reiniciarParaPruebas(false);
    reportar(new Error('x'), { paso: 'api' });
    expect(withScope).not.toHaveBeenCalled();
  });

  it('un error repetido se envía una sola vez dentro del intervalo', () => {
    reportar(new Error('x'), { paso: 'api' });
    reportar(new Error('x'), { paso: 'api' });
    reportar(new Error('x'), { paso: 'api', pedidoId: 'otro' });
    expect(withScope).toHaveBeenCalledTimes(2);
  });

  it('si Sentry falla, no lanza', () => {
    withScope.mockImplementation(() => {
      throw new Error('Sentry caído');
    });
    expect(() => reportar(new Error('x'), { paso: 'api' })).not.toThrow();
  });

  it('quita petición, usuario y datos del mensaje antes de enviar', () => {
    const evento = sanearEvento({
      type: undefined,
      request: { data: 'cuerpo' },
      user: { ip_address: '1.2.3.4' },
      server_name: 'host',
      breadcrumbs: [{ message: 'algo' }],
      exception: { values: [{ value: 'correo a@b.com' }] },
    });
    expect(evento.request).toBeUndefined();
    expect(evento.user).toBeUndefined();
    expect(evento.breadcrumbs).toBeUndefined();
    expect(evento.exception?.values?.[0].value).toBe('correo [correo]');
  });

  it.each([new ConflictException('El negocio está cerrado'), new BadRequestException(['clienteTelefono inválido'])])(
    'un rechazo esperado no se reporta y responde igual',
    (error) => {
      const filtro = new MonitoreoExceptionFilter();
      filtro.catch(error, host('/public/tenants/:slug/orders'));
      expect(withScope).not.toHaveBeenCalled();
      expect(responder).toHaveBeenCalledWith(error, expect.anything());
    },
  );

  it('un 5xx se reporta; uno ya reportado no se repite', () => {
    const filtro = new MonitoreoExceptionFilter();
    filtro.catch(new Error('boom'), host('/public/tenants/:slug/orders'));
    filtro.catch(marcarReportado(new ServiceUnavailableException('x')), host('/public/tenants/:slug/orders'));
    expect(withScope).toHaveBeenCalledTimes(1);
  });

  it('clasifica el paso del flujo por la ruta', () => {
    expect(pasoDeRuta('POST', '/public/tenants/:slug/orders')).toBe('crear_pedido');
    expect(pasoDeRuta('GET', '/public/tenants/:slug/catalog')).toBe('cargar_tienda');
    expect(pasoDeRuta('POST', '/webhooks/stripe')).toBe('webhook_stripe');
    expect(pasoDeRuta('GET', '/orders')).toBe('api');
  });
});
