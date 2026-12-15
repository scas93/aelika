import request from 'supertest';
import { AHORA, bodyCheckout, postCheckout, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import { listaParaPublicar, registrarYVerificar } from './registro-helpers';

// Paso 5 del alta («Cómo vendes»): guardado, retorno, permisos y lo que la tienda aplica después.
const abierto = { abierto: true, apertura: '09:00', cierre: '18:00' };
const cerrado = { abierto: false };
const semana = (dia: object = abierto) => ({
  lunes: dia,
  martes: dia,
  miercoles: dia,
  jueves: dia,
  viernes: dia,
  sabado: dia,
  domingo: cerrado,
});
const PASO = {
  horarioAtencion: semana(),
  anticipacionPickupMinutos: 1440,
  diasMaxAgendarPickup: 7,
};

describe('Alta: paso 5 «Cómo vendes»', () => {
  const s = usarSuite();
  const anon = () => request(s.h.app.getHttpServer());

  async function duenoEnPaso5(slug: string) {
    const sesion = await registrarYVerificar(s.h, {
      email: `${slug}@venta.mx`,
      nombreNegocio: slug,
      slug,
    });
    const auth = { Authorization: `Bearer ${sesion.accessToken}` };
    const login = () =>
      anon()
        .post('/auth/login')
        .send({
          email: `${slug}@venta.mx`,
          password: 'contrasena-larga-1234',
        });
    return { auth, login };
  }

  it('antes del paso 5 la tienda sigue sin horario y el paso no se puede saltar', async () => {
    const { auth } = await duenoEnPaso5('salta-paso');
    const antes = await anon().get('/tenant/alta/venta').set(auth);
    expect(antes.body).toMatchObject({ configurado: false, pasoAlta: 4 });
    expect(
      (await anon().put('/tenant/alta/venta').set(auth).send(PASO)).status,
    ).toBe(409);
    const t = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { slug: 'salta-paso' },
    });
    expect(t).toMatchObject({ pasoAlta: 4, diasMaxAgendarPickup: 0 });
  });

  it('guarda, avanza, se vuelve a leer y la tienda aplica lo elegido; domicilio no cambia', async () => {
    const { auth, login } = await duenoEnPaso5('paso-cinco');
    await anon()
      .patch('/tenant/marca')
      .set(auth)
      .send({ colorMarca: 'AZUL', terminarPasoAlta: true })
      .expect(200);
    expect((await login()).body.pasoAlta).toBe(5);

    const r = await anon().put('/tenant/alta/venta').set(auth).send(PASO);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      anticipacionPickupMinutos: 1440,
      diasMaxAgendarPickup: 7,
      configurado: true,
      pasoAlta: 6,
    });
    expect(r.body.horarioAtencion.domingo).toEqual({
      abierto: false,
      apertura: null,
      cierre: null,
    });
    expect((await login()).body.pasoAlta).toBe(6);

    // Repetirlo no retrocede el avance.
    await anon()
      .put('/tenant/alta/venta')
      .set(auth)
      .send({ ...PASO, diasMaxAgendarPickup: 15 })
      .expect(200);
    const t = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { slug: 'paso-cinco' },
    });
    expect(t).toMatchObject({
      pasoAlta: 6,
      diasMaxAgendarPickup: 15,
      anticipacionDomicilioMinutos: 0,
      diasMaxAgendarDomicilio: 0,
    });

    await listaParaPublicar(s.h, 'paso-cinco');
    await anon().post('/tenant/me/publicar').set(auth).expect(200);
    const publica = await anon().get('/public/tenants/paso-cinco');
    expect(publica.body).toMatchObject({
      anticipacionPickupMinutos: 1440,
      diasMaxAgendarPickup: 15,
    });
    expect(
      (await anon().get('/public/tenants/paso-cinco/puntos-envio')).body,
    ).toEqual([]);
  });

  it('valida horario, al menos un día y las opciones permitidas, sin guardar nada', async () => {
    const { auth } = await duenoEnPaso5('valida-paso');
    await anon()
      .patch('/tenant/marca')
      .set(auth)
      .send({ colorMarca: 'TINTA', terminarPasoAlta: true });
    const malos = [
      { horarioAtencion: semana({ ...abierto, cierre: '09:00' }) },
      { horarioAtencion: semana({ ...abierto, apertura: '19:00' }) },
      { horarioAtencion: semana(cerrado) },
      { horarioAtencion: undefined },
      { anticipacionPickupMinutos: 45 },
      { diasMaxAgendarPickup: 0 },
      { diasMaxAgendarPickup: 10 },
    ];
    for (const cambio of malos) {
      const r = await anon()
        .put('/tenant/alta/venta')
        .set(auth)
        .send({ ...PASO, ...cambio });
      expect([cambio, r.status]).toEqual([cambio, 400]);
    }
    const t = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { slug: 'valida-paso' },
    });
    expect(t).toMatchObject({ pasoAlta: 5, diasMaxAgendarPickup: 0 });
  });

  it('solo el Admin; un negocio existente no se modifica por aquí', async () => {
    for (const rol of ['GERENTE', 'OPERADOR'] as const) {
      const api = apiRol(s.h, s.base, rol);
      expect((await api.get('/tenant/alta/venta')).status).toBe(403);
      expect((await api.put('/tenant/alta/venta').send(PASO)).status).toBe(403);
    }
    const antes = await s.h.prisma.tenant.findUniqueOrThrow({
      where: { id: s.base.tenant.id },
    });
    const r = await apiRol(s.h, s.base, 'DUENO')
      .put('/tenant/alta/venta')
      .send(PASO);
    expect(r.status).toBe(409);
    expect(
      await s.h.prisma.tenant.findUniqueOrThrow({
        where: { id: s.base.tenant.id },
      }),
    ).toEqual(antes);
  });

  it('cerrado en este momento, recibe pedidos para un día y hora válidos, no «lo antes posible»', async () => {
    expect(AHORA).toBe('2026-09-30T16:00:00.000Z'); // miércoles 10:00 CDMX
    await s.h.prisma.tenant.update({
      where: { id: s.base.tenant.id },
      data: {
        horarioAtencion: {
          ...semana(cerrado),
          jueves: { abierto: true, apertura: '09:00', cierre: '18:00' },
        },
        anticipacionPickupMinutos: 1440,
        diasMaxAgendarPickup: 7,
      },
    });
    const pedir = (extra: Record<string, unknown>) =>
      postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, extra));
    const hora = { horaRecogidaTipo: 'HORA_ESPECIFICA', horaRecogida: '12:00' };

    const bien = await pedir({ ...hora, fechaEntrega: '2026-10-01' });
    expect(bien.status).toBe(201);
    expect(bien.body).toMatchObject({
      fechaEntrega: '2026-10-01',
      horaRecogida: '12:00',
    });
    // Un día cerrado se sigue rechazando.
    const diaCerrado = await pedir({ ...hora, fechaEntrega: '2026-10-02' });
    expect([diaCerrado.status, diaCerrado.body.message]).toEqual([
      409,
      'El negocio no tiene horario disponible ese día',
    ]);
    const yaMismo = await pedir({ horaRecogidaTipo: 'LO_ANTES_POSIBLE' });
    expect(yaMismo.status).toBe(409);
  });

  it('cerrado por horario: un día festivo futuro se rechaza, y si el festivo es hoy no entra nada', async () => {
    await s.h.prisma.tenant.update({
      where: { id: s.base.tenant.id },
      data: {
        horarioAtencion: {
          ...semana(),
          miercoles: {
            abierto: true,
            apertura: '18:00',
            cierre: '20:00',
          },
        },
        diasMaxAgendarPickup: 7,
      },
    });
    const cerrar = (fecha: string) =>
      s.h.prisma.diaSinEntrega.create({
        data: {
          tenantId: s.base.tenant.id,
          fecha: new Date(`${fecha}T00:00:00.000Z`),
        },
      });
    const pedir = (fechaEntrega: string) =>
      postCheckout(
        s.h,
        s.base.tenant.slug,
        bodyCheckout(s.base, {
          horaRecogidaTipo: 'HORA_ESPECIFICA',
          horaRecogida: '12:00',
          fechaEntrega,
        }),
      );
    await cerrar('2026-10-01');
    expect((await pedir('2026-10-01')).body.code).toBe('DIA_CERRADO');
    expect((await pedir('2026-10-02')).status).toBe(201);
    await cerrar('2026-09-30');
    expect((await pedir('2026-10-02')).body.code).toBe('DIA_CERRADO');
  });
});
