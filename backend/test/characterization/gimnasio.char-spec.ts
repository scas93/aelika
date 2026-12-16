import type { Server } from 'http';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import request from 'supertest';
import * as monitoreo from '../../src/monitoreo/monitoreo';
import { IS_PUBLIC_KEY } from '../../src/auth/decorators/public.decorator';
import { ReglaBarridoService } from '../../src/notificaciones-reglas/regla-barrido.service';
import { ReglaCandadoService } from '../../src/notificaciones-reglas/regla-candado.service';
import { ReglasFiltroService } from '../../src/notificaciones-reglas/reglas-filtro.service';
import { tokenFor } from './auth';
import { auth, bodyCheckout, postCheckout, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import { LLAVE_PLATAFORMA } from './registro-helpers';

// Gimnasio, etapa 0 (docs/gimnasio.md): el tipo existe, se crea solo desde plataforma y no obtiene nada de los demás tipos.
describe('Gimnasio · etapa 0', () => {
  const s = usarSuite();
  const anon = () => request(s.h.app.getHttpServer() as Server);
  const UUID = '00000000-0000-0000-0000-000000000000';
  const CODIGO = 'TIPO_NEGOCIO_NO_SOPORTADO';

  const crearPorPlataforma = () =>
    anon()
      .post('/platform/tenants')
      .set('X-Platform-Key', LLAVE_PLATAFORMA)
      .send({
        nombreNegocio: 'Gimnasio de Prueba',
        slug: 'gimnasio-prueba',
        nombreDueno: 'Dueña',
        email: 'duena@gimnasio.test',
        password: 'contrasena-larga-1234',
        tipoStorefront: 'GIMNASIO',
        giroNegocio: 'OTRO',
      });

  /** El gimnasio con un usuario por rol. */
  async function gimnasio() {
    expect((await crearPorPlataforma()).status).toBe(201);
    const tenant = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { slug: 'gimnasio-prueba' },
      include: { users: true },
    });
    const dueno = tenant.users[0];
    const crear = (rol: 'GERENTE' | 'OPERADOR') =>
      s.h.prisma.user.create({
        data: {
          tenantId: tenant.id,
          nombre: rol,
          email: `${rol.toLowerCase()}@gimnasio.test`,
          passwordHash: 'x',
          rol,
        },
      });
    const usuarios = {
      DUENO: dueno,
      GERENTE: await crear('GERENTE'),
      OPERADOR: await crear('OPERADOR'),
    };
    const api = (rol: keyof typeof usuarios) =>
      auth(s.h, tokenFor(s.h.jwt, usuarios[rol], tenant.id, rol));
    return { tenant, api };
  }

  /** Todas las rutas con sesión de la aplicación, leídas de los controladores (incluye las que se agreguen después). */
  function rutasDelPanel(): Array<{
    metodo: 'get' | 'post' | 'put' | 'patch' | 'delete';
    url: string;
  }> {
    const rutas: ReturnType<typeof rutasDelPanel> = [];
    for (const modulo of s.h.app.get(ModulesContainer).values()) {
      for (const { metatype } of modulo.controllers.values()) {
        const clase = metatype as unknown as {
          prototype: Record<string, unknown>;
        } & object;
        const base =
          (Reflect.getMetadata(PATH_METADATA, clase) as string) ?? '';
        for (const nombre of Object.getOwnPropertyNames(clase.prototype)) {
          const metodo = clase.prototype[nombre] as object;
          if (typeof metodo !== 'function' || nombre === 'constructor')
            continue;
          const verbo = Reflect.getMetadata(METHOD_METADATA, metodo) as
            RequestMethod | undefined;
          if (verbo === undefined) continue;
          if (
            Reflect.getMetadata(IS_PUBLIC_KEY, metodo) ||
            Reflect.getMetadata(IS_PUBLIC_KEY, clase)
          )
            continue;
          const url =
            `/${base}/${Reflect.getMetadata(PATH_METADATA, metodo) as string}`
              .replace(/\/+/g, '/')
              .replace(/(.)\/$/, '$1')
              .replace(/:fecha/g, '2026-09-30')
              .replace(/:\w+/g, UUID);
          rutas.push({
            metodo: RequestMethod[verbo].toLowerCase() as 'get',
            url,
          });
        }
      }
    }
    return rutas;
  }

  it('la plataforma crea un gimnasio en local/staging: activo, con la tienda sin publicar', async () => {
    const { tenant } = await gimnasio();
    expect(tenant.tipoStorefront).toBe('GIMNASIO');
    expect(tenant.estadoTienda).toBe('BORRADOR');
    expect(tenant.estadoCuenta).toBe('ACTIVA');
    expect(tenant.colorMarca).toBeNull();
  });

  it('en el proyecto de producción la plataforma no crea gimnasios', async () => {
    const previo = process.env.RAILWAY_PROJECT_NAME;
    process.env.RAILWAY_PROJECT_NAME = 'aelika-production';
    try {
      const res = await crearPorPlataforma();
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(CODIGO);
      expect(
        await s.h.prisma.tenant.count({
          where: { tipoStorefront: 'GIMNASIO' },
        }),
      ).toBe(0);
    } finally {
      if (previo === undefined) delete process.env.RAILWAY_PROJECT_NAME;
      else process.env.RAILWAY_PROJECT_NAME = previo;
    }
  });

  it('toda ruta del panel responde «tipo no habilitado» a los tres roles, salvo las que el gimnasio tiene abiertas', async () => {
    const { api } = await gimnasio();
    // Lo abierto a propósito: la sesión, las rutas propias (/gimnasio) y Usuarios. Qué rol usa cada una se prueba en
    // gimnasio-catalogo.char-spec.ts.
    const abiertas = (metodo: string, url: string) =>
      ['get /auth/me', 'patch /auth/change-password'].includes(
        `${metodo} ${url}`,
      ) ||
      url.startsWith('/gimnasio/') ||
      url === '/users' ||
      url.startsWith('/users/');
    const rutas = rutasDelPanel();
    expect(rutas.length).toBeGreaterThan(80);
    const fallos: string[] = [];
    for (const rol of ['DUENO', 'GERENTE', 'OPERADOR'] as const) {
      for (const { metodo, url } of rutas) {
        if (abiertas(metodo, url)) continue;
        const res = await api(rol)[metodo](url).send({});
        if (res.status !== 403 || res.body.code !== CODIGO)
          fallos.push(`${rol} ${metodo} ${url} → ${res.status}`);
      }
      const yo = await api(rol).get('/auth/me');
      expect(yo.status).toBe(200);
      expect(yo.body.tenant.tipoStorefront).toBe('GIMNASIO');
    }
    expect(fallos).toEqual([]);
  });

  it('la tienda pública y el bot no le sirven nada de menudeo ni mayoreo (sin 500)', async () => {
    const { tenant } = await gimnasio();
    const slug = tenant.slug;
    const reportar = jest.spyOn(monitoreo, 'reportar');
    const info = await anon().get(`/public/tenants/${slug}`);
    expect([info.status, info.body.code]).toEqual([
      404,
      'TIENDA_NO_DISPONIBLE',
    ]);
    for (const res of [
      await anon().get(`/public/tenants/${slug}/catalog`),
      await anon().get(`/public/tenants/${slug}/puntos-envio`),
      await anon().post(`/public/tenants/${slug}/orders`).send({}),
      await anon().get(`/public/pedidos-b2b/tenants/${slug}`),
      await anon().post(`/public/pedidos-b2b/tenants/${slug}/pedidos`).send({}),
      await anon()
        .post(`/public/lealtad/tenants/${slug}/clientes`)
        .send({ nombre: 'Ana', telefono: '5511112222' }),
      await anon()
        .post('/portal/acceso/pedir-codigo')
        .set('x-portal-request', '1')
        .send({ slug, telefono: '5511112222' }),
    ]) {
      expect(res.status).toBe(404);
    }
    // Aunque alguien lo marcara como publicado, sigue sin tienda.
    await s.h.prisma.tenant.update({
      where: { id: tenant.id },
      data: { estadoTienda: 'PUBLICADA' },
    });
    expect((await anon().get(`/public/tenants/${slug}`)).status).toBe(404);
    const bot = await anon()
      .get('/internal/bot-config')
      .set('X-Api-Key', tenant.botApiKey);
    expect([bot.status, bot.body.code]).toEqual([403, CODIGO]);
    expect(
      reportar.mock.calls.filter(([, c]) => c?.paso === 'tipo_no_soportado'),
    ).toEqual([]);
    reportar.mockRestore();
  });

  it('con un gimnasio presente, el barrido no envía ni reporta y menudeo sigue igual', async () => {
    const { tenant } = await gimnasio();
    await s.h.prisma.cliente.create({
      data: {
        tenantId: tenant.id,
        canal: 'B2C',
        telefono: '5511113333',
        nombre: 'Socio',
        primerPedidoAt: new Date(),
        ultimoPedidoAt: new Date(),
      },
    });
    await s.h.prisma.regla.create({
      data: {
        tenantId: tenant.id,
        nombre: 'No debe correr',
        trigger: 'ESTADO_CLIENTE',
        filtro: [],
        plantillaNombre: 'x',
        plantillaIdioma: 'es',
        plantillaCategoria: 'UTILITY',
      },
    });
    const reportar = jest.spyOn(monitoreo, 'reportar');
    const enviar = jest.fn();
    const stats = await new ReglaBarridoService(
      s.h.prisma,
      new ReglasFiltroService(s.h.prisma),
      new ReglaCandadoService(s.h.prisma),
      { enviar } as never,
    ).ejecutarBarrido();
    expect(stats.reglasConError).toBe(0);
    expect(enviar).not.toHaveBeenCalled();
    expect(reportar).not.toHaveBeenCalled();
    reportar.mockRestore();

    expect(
      (await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base)))
        .status,
    ).toBe(201);
    for (const url of [
      '/orders',
      '/products',
      '/payments',
      '/tenant/me',
      '/users',
    ]) {
      expect((await apiRol(s.h, s.base, 'DUENO').get(url)).status).toBe(200);
    }
  });
});
