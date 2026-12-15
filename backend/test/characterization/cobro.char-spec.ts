import request from 'supertest';
import { bodyCheckout, postCheckout, usarSuite } from './helpers';
import { apiRol } from './b2b-helpers';
import { listaParaPublicar, registrarYVerificar } from './registro-helpers';

// Paso 6 del alta, criterio único de «Conectado», regreso de Stripe y aislamiento entre negocios. Stripe es falso.
const PANEL = 'http://localhost:3000';

describe('Métodos de pago y conexión con Stripe', () => {
  const s = usarSuite();
  const anon = () => request(s.h.app.getHttpServer());

  /** Sustituye las llamadas a Accounts v2: `estado` decide lo que Stripe reporta. */
  function stripeFalso() {
    const estado = { charges: 'pending', payouts: 'pending' };
    // El reloj de las pruebas está congelado: los ids se numeran.
    let n = 0;
    const create = jest.fn(() => Promise.resolve({ id: `acct_falsa_${++n}` }));
    const link = jest.fn<Promise<{ url: string }>, [any]>(() =>
      Promise.resolve({ url: 'https://connect.stripe.test/x' }),
    );
    const retrieve = jest.fn(() =>
      Promise.resolve({
        configuration: {
          merchant: {
            capabilities: { card_payments: { status: estado.charges } },
          },
          recipient: {
            capabilities: {
              stripe_balance: { payouts: { status: estado.payouts } },
            },
          },
        },
      }),
    );
    const core = s.h.stripe.v2.core as any;
    core.accounts.create = create;
    core.accounts.retrieve = retrieve;
    core.accountLinks.create = link;
    return { estado, create, link, retrieve };
  }

  /** Dueño nuevo que ya pasó la marca y «Cómo vendes»: queda en el paso 6. */
  async function duenoEnPaso6(slug: string) {
    const sesion = await registrarYVerificar(s.h, {
      email: `${slug}@cobro.mx`,
      nombreNegocio: slug,
      slug,
    });
    const auth = { Authorization: `Bearer ${sesion.accessToken}` };
    await anon()
      .patch('/tenant/marca')
      .set(auth)
      .send({ colorMarca: 'TINTA', terminarPasoAlta: true })
      .expect(200);
    const abierto = { abierto: true, apertura: '08:00', cierre: '22:00' };
    await anon()
      .put('/tenant/alta/venta')
      .set(auth)
      .send({
        horarioAtencion: Object.fromEntries(
          [
            'lunes',
            'martes',
            'miercoles',
            'jueves',
            'viernes',
            'sabado',
            'domingo',
          ].map((d) => [d, abierto]),
        ),
        anticipacionPickupMinutos: 0,
        diasMaxAgendarPickup: 7,
      })
      .expect(200);
    const tenant = () =>
      s.h.prisma.tenant.findUniqueOrThrow({ where: { slug } });
    const guardar = (aceptaEfectivo: boolean, aceptaTarjeta: boolean) =>
      anon()
        .put('/tenant/alta/cobro')
        .set(auth)
        .send({ aceptaEfectivo, aceptaTarjeta });
    const publica = async () =>
      (await anon().get(`/public/tenants/${slug}`)).body;
    const conectar = (body: object = { destino: 'alta' }, origen = PANEL) =>
      anon()
        .post('/tenant/me/stripe-account')
        .set(auth)
        .set('Origin', origen)
        .send(body);
    const estado = () => anon().get('/tenant/me/stripe-status').set(auth);
    return { auth, tenant, guardar, publica, conectar, estado, sesion };
  }

  it('solo efectivo: avanza el alta y la tienda cobra solo en efectivo', async () => {
    const d = await duenoEnPaso6('solo-efectivo');
    const r = await d.guardar(true, false);
    expect(r.status).toBe(200);
    // Sigue el paso 7 (avisos).
    expect(r.body).toMatchObject({ pasoAlta: 7, stripeCuenta: false });
    await listaParaPublicar(s.h, 'solo-efectivo');
    await anon().post('/tenant/me/publicar').set(d.auth).expect(200);
    expect(await d.publica()).toMatchObject({
      aceptaEfectivo: true,
      aceptaTarjeta: false,
    });
  });

  it('sin ningún método activo no avanza, aunque marque tarjeta sin conectar', async () => {
    const d = await duenoEnPaso6('sin-metodo');
    for (const tarjeta of [false, true]) {
      const r = await d.guardar(false, tarjeta);
      expect(r.status).toBe(400);
      expect(r.body.message).toContain('Deja al menos un método de pago');
    }
    expect(await d.tenant()).toMatchObject({
      pasoAlta: 6,
      aceptaEfectivo: true,
    });
  });

  it('conectar: regresa al paso del alta, pendiente no ofrece tarjeta y con cobros sí; panel y tienda coinciden', async () => {
    const falso = stripeFalso();
    const d = await duenoEnPaso6('con-stripe');
    const r = await d.conectar();
    expect(r.status).toBe(201);
    expect(
      falso.link.mock.calls[0][0].use_case.account_onboarding,
    ).toMatchObject({
      return_url: `${PANEL}/registrar-negocio?stripe=volvio`,
      refresh_url: `${PANEL}/registrar-negocio?stripe=expirado`,
    });
    // En el alta no se pide correo: se usa el del Admin.
    expect((await d.tenant()).stripeContactEmail).toBe('con-stripe@cobro.mx');
    // Se abre la tienda sin publicar por el endpoint: publicar termina el alta y la prueba sigue usando el paso 6.
    await s.h.prisma.tenant.update({
      where: { slug: 'con-stripe' },
      data: { estadoTienda: 'PUBLICADA' },
    });

    expect((await d.estado()).body).toMatchObject({ chargesEnabled: false });
    expect((await d.publica()).aceptaTarjeta).toBe(false);
    expect((await d.guardar(false, true)).status).toBe(400);

    // Cobros habilitados y depósitos todavía no: ya es «Conectado» y la tienda ofrece tarjeta.
    falso.estado.charges = 'active';
    expect((await d.estado()).body).toMatchObject({
      chargesEnabled: true,
      payoutsEnabled: false,
    });
    expect((await d.publica()).aceptaTarjeta).toBe(true);
    expect((await d.guardar(false, true)).status).toBe(200);
    expect(await d.publica()).toMatchObject({
      aceptaEfectivo: false,
      aceptaTarjeta: true,
    });
  });

  it('la tarjeta se puede apagar solo con efectivo encendido, y apagada no se cobra', async () => {
    const d = await duenoEnPaso6('apaga-tarjeta');
    await s.h.prisma.tenant.update({
      where: { slug: 'apaga-tarjeta' },
      data: { stripeAccountId: 'acct_x', stripeChargesEnabled: true },
    });
    const patch = (body: object) =>
      anon().patch('/tenant/me').set(d.auth).send(body);
    await patch({ aceptaEfectivo: false }).expect(200);
    expect((await patch({ aceptaTarjeta: false })).status).toBe(409);
    await patch({ aceptaEfectivo: true, aceptaTarjeta: false }).expect(200);
    expect((await patch({ aceptaEfectivo: false })).status).toBe(409);

    const base = s.base.tenant;
    await s.h.prisma.tenant.update({
      where: { id: base.id },
      data: {
        stripeAccountId: 'acct_base',
        stripeChargesEnabled: true,
        aceptaTarjeta: false,
      },
    });
    const pedido = await postCheckout(
      s.h,
      base.slug,
      bodyCheckout(s.base, { metodoPago: 'TARJETA' }),
    );
    expect(pedido.status).toBe(409);
  });

  it('el origen no autorizado no decide a dónde regresa Stripe; el destino no admite direcciones', async () => {
    const falso = stripeFalso();
    const d = await duenoEnPaso6('origen-raro');
    await d.conectar({ destino: 'ajustes' }, PANEL).expect(400); // Ajustes exige el correo capturado.
    await d.conectar({ destino: 'alta' }, 'https://malo.example').expect(201);
    const urls = falso.link.mock.calls[0][0].use_case.account_onboarding;
    expect(urls.return_url).toContain('/internal/stripe/onboarding-complete');
    expect(JSON.stringify(urls)).not.toContain('malo.example');
    await d.conectar({ destino: 'https://malo.example' }).expect(400);
    await d.conectar({ destino: 'ajustes' }).expect(201);
    expect(
      falso.link.mock.calls[1][0].use_case.account_onboarding.return_url,
    ).toBe(`${PANEL}/dashboard/ajustes/pagos?stripe=volvio`);
  });

  it('un negocio no ve ni modifica la conexión de otro', async () => {
    const falso = stripeFalso();
    const a = await duenoEnPaso6('negocio-a');
    const b = await duenoEnPaso6('negocio-b');
    await b.conectar().expect(201);
    const cuentaB = (await b.tenant()).stripeAccountId;
    const antes = await b.tenant();
    falso.estado.charges = 'active';
    // Ni la URL ni el cuerpo cambian el negocio: siempre es el de la sesión.
    const r = await anon()
      .get(`/tenant/me/stripe-status?tenantId=${antes.id}&account=${cuentaB}`)
      .set(a.auth);
    expect(r.body).toMatchObject({ estado: 'sin_cuenta' });
    await anon()
      .put('/tenant/alta/cobro')
      .set(a.auth)
      .send({ aceptaEfectivo: true, aceptaTarjeta: false, tenantId: antes.id })
      .expect(200);
    await a.conectar({ destino: 'alta', stripeAccountId: cuentaB }).expect(201);
    expect((await a.tenant()).stripeAccountId).not.toBe(cuentaB);
    expect(await b.tenant()).toEqual(antes);
  });

  it('solo el Admin; un negocio existente no cambia por el endpoint del alta', async () => {
    for (const rol of ['GERENTE', 'OPERADOR'] as const) {
      const api = apiRol(s.h, s.base, rol);
      expect((await api.get('/tenant/alta/cobro')).status).toBe(403);
      expect(
        (
          await api
            .put('/tenant/alta/cobro')
            .send({ aceptaEfectivo: true, aceptaTarjeta: false })
        ).status,
      ).toBe(403);
      expect((await api.post('/tenant/me/stripe-account', {})).status).toBe(
        403,
      );
    }
    const r = await apiRol(s.h, s.base, 'DUENO')
      .put('/tenant/alta/cobro')
      .send({ aceptaEfectivo: true, aceptaTarjeta: false });
    expect(r.status).toBe(409);
  });
});
