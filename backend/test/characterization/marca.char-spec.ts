import request from 'supertest';
import { deflateSync, crc32 } from 'zlib';
import { usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import { listaParaPublicar, registrarYVerificar } from './registro-helpers';
import { tokenFor } from './auth';

// Marca del negocio (logo y color): endpoints /tenant/marca, paso 4 del alta y lo que ve la tienda pública.
const bloque = (tipo: string, datos: Buffer) => {
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const b = Buffer.alloc(cuerpo.length + 8);
  b.writeUInt32BE(datos.length, 0);
  cuerpo.copy(b, 4);
  b.writeUInt32BE(crc32(cuerpo), b.length - 4);
  return b;
};
/** PNG real de 1 × 1. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  bloque('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
  bloque('IDAT', deflateSync(Buffer.from([0, 0, 0, 0]))),
  bloque('IEND', Buffer.alloc(0)),
]);

describe('Marca del negocio', () => {
  const s = usarSuite();
  const anon = () => request(s.h.app.getHttpServer());
  const tokenDueno = () =>
    tokenFor(s.h.jwt, s.base.dueno, s.base.tenant.id, 'DUENO');
  const tenant = () =>
    s.h.prisma.tenant.findUniqueOrThrow({ where: { id: s.base.tenant.id } });
  const subir = (token: string, contenido: Buffer, nombre = 'logo.png') =>
    anon()
      .post('/tenant/marca/logo')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', contenido, nombre);

  it('un negocio existente no tiene marca configurada y la tienda lo dice', async () => {
    expect(await tenant()).toMatchObject({ colorMarca: null, pasoAlta: null });
    const r = await anon().get(`/public/tenants/${s.base.tenant.slug}`);
    expect(r.body).toMatchObject({ colorMarca: null, logoUrl: null });
  });

  it('el Admin y el Gerente ven la marca, solo el Admin la cambia y el Operador no accede', async () => {
    for (const rol of ['DUENO', 'GERENTE'] as const) {
      expect((await apiRol(s.h, s.base, rol).get('/tenant/marca')).status).toBe(
        200,
      );
    }
    for (const rol of ['GERENTE', 'OPERADOR'] as const) {
      const api = apiRol(s.h, s.base, rol);
      expect(
        (await api.patch('/tenant/marca').send({ colorMarca: 'ROSA' })).status,
      ).toBe(403);
      expect((await api.post('/tenant/marca/logo')).status).toBe(403);
      expect((await api.delete('/tenant/marca/logo')).status).toBe(403);
    }
    expect((await anon().get('/tenant/marca')).status).toBe(401);
    expect(s.h.fakes.r2Subir).not.toHaveBeenCalled();
    expect((await tenant()).colorMarca).toBeNull();
  });

  it('el Operador no consulta nada de la configuración del negocio', async () => {
    const operador = apiRol(s.h, s.base, 'OPERADOR');
    for (const ruta of [
      '/tenant/marca',
      '/tenant/me',
      '/tenant/me/stripe-status',
      '/tenant/negocio',
      '/users',
      '/notificaciones/canales',
      '/notificaciones/eventos',
      '/notificaciones/resumen-semanal/clientes/config',
      '/reglas',
    ]) {
      expect([ruta, (await operador.get(ruta)).status]).toEqual([ruta, 403]);
    }
  });

  it('solo acepta los cuatro colores y la tienda pública refleja el cambio', async () => {
    const dueno = apiRol(s.h, s.base, 'DUENO');
    for (const colorMarca of ['VERDE', '#ff0000', null]) {
      expect(
        (await dueno.patch('/tenant/marca').send({ colorMarca })).status,
      ).toBe(400);
    }
    expect(
      (await dueno.patch('/tenant/marca').send({ colorMarca: 'VIOLETA' }))
        .status,
    ).toBe(200);
    expect(
      (await anon().get(`/public/tenants/${s.base.tenant.slug}`)).body
        .colorMarca,
    ).toBe('VIOLETA');
  });

  it('dueño nuevo: queda en el paso 4, sube logo y color, y todo aparece en su tienda', async () => {
    const sesion = await registrarYVerificar(s.h, {
      email: 'marca@nuevo.mx',
      nombreNegocio: 'La Espiga',
      slug: 'la-espiga-marca',
    });
    expect(sesion).toMatchObject({ pasoAlta: 4 });
    const t = sesion.accessToken;
    const auth = { Authorization: `Bearer ${t}` };
    expect((await anon().get('/tenant/marca').set(auth)).body).toMatchObject({
      colorMarca: 'TINTA',
      logoUrl: null,
      pasoAlta: 4,
    });

    const login = () =>
      anon()
        .post('/auth/login')
        .send({ email: 'marca@nuevo.mx', password: 'contrasena-larga-1234' });
    expect((await login()).body.pasoAlta).toBe(4);

    // En borrador también se puede subir.
    const conLogo = await subir(t, PNG);
    expect(conLogo.status).toBe(201);
    expect(conLogo.body.logoUrl).toContain('/logos/');

    const fin = await anon()
      .patch('/tenant/marca')
      .set(auth)
      .send({ colorMarca: 'ROSA', terminarPasoAlta: true });
    expect(fin.body).toMatchObject({
      colorMarca: 'ROSA',
      logoUrl: conLogo.body.logoUrl,
      pasoAlta: 5,
    });
    expect((await login()).body.pasoAlta).toBe(5);

    await listaParaPublicar(s.h, 'la-espiga-marca');
    await anon().post('/tenant/me/publicar').set(auth).expect(200);
    const publica = await anon().get('/public/tenants/la-espiga-marca');
    expect(publica.body).toMatchObject({
      colorMarca: 'ROSA',
      logoUrl: conLogo.body.logoUrl,
    });
  });

  it('rechaza por contenido: ejecutable renombrado, SVG, PNG truncado y archivo de más de 5 MB', async () => {
    const t = tokenDueno();
    const falsos: [Buffer, string][] = [
      [Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]), 'logo.png'],
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'logo.svg'],
      [PNG.subarray(0, 30), 'logo.png'],
    ];
    for (const [contenido, nombre] of falsos)
      expect((await subir(t, contenido, nombre)).status).toBe(400);
    expect((await subir(t, Buffer.alloc(5 * 1024 * 1024 + 10))).status).toBe(
      413,
    );
    expect(s.h.fakes.r2Subir).not.toHaveBeenCalled();
    expect((await tenant()).logoUrl).toBeNull();
  });

  it('reemplazar y quitar borran el archivo anterior', async () => {
    const t = tokenDueno();
    const primero = (await subir(t, PNG)).body.logoUrl as string;
    const segundo = (await subir(t, PNG)).body.logoUrl as string;
    expect(segundo).not.toBe(primero);
    expect(s.h.fakes.r2Borrar).toHaveBeenLastCalledWith(
      primero,
      `logos/${s.base.tenant.id}/`,
    );

    const r = await apiRol(s.h, s.base, 'DUENO').delete('/tenant/marca/logo');
    expect(r.body).toMatchObject({ logoUrl: null, colorMarca: 'TINTA' });
    expect(s.h.fakes.r2Borrar).toHaveBeenLastCalledWith(
      segundo,
      `logos/${s.base.tenant.id}/`,
    );
  });

  it('dos subidas a la vez dejan un solo logo y borran el que sobra', async () => {
    const t = tokenDueno();
    const [a, b] = await Promise.all([subir(t, PNG), subir(t, PNG)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const final = (await tenant()).logoUrl!;
    const subidos = await Promise.all(
      s.h.fakes.r2Subir.mock.results.map((r) => r.value as Promise<string>),
    );
    const borrados = s.h.fakes.r2Borrar.mock.calls
      .map((c) => c[0] as string | null)
      .filter(Boolean);
    expect(borrados.sort()).toEqual(subidos.filter((u) => u !== final).sort());
  });

  it('cada quien ve y cambia solo su negocio', async () => {
    const otro = await registrarYVerificar(s.h, {
      email: 'otro@marca.mx',
      nombreNegocio: 'Otro',
      slug: 'otro-marca',
    });
    const auth = { Authorization: `Bearer ${otro.accessToken}` };
    await anon()
      .patch('/tenant/marca')
      .set(auth)
      .send({ colorMarca: 'AZUL', tenantId: s.base.tenant.id })
      .expect(200);
    await subir(otro.accessToken, PNG).field('tenantId', s.base.tenant.id);
    expect(await tenant()).toMatchObject({ colorMarca: null, logoUrl: null });
    expect(
      (await apiRol(s.h, s.base, 'DUENO').get('/tenant/marca')).body.slug,
    ).toBe(s.base.tenant.slug);
  });
});
