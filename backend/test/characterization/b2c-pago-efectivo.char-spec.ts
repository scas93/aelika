import { conectarStripe, seedPromocion } from './db';
import { apiRol } from './b2b-helpers';
import { bodyCheckout, cederEventLoop, postCheckout, usarSuite } from './helpers';
import request from 'supertest';

// Interruptor por negocio del pago en efectivo (Tenant.aceptaEfectivo): default encendido, solo se apaga con tarjeta activa,
// el servidor rechaza efectivo si está apagado, nunca reactiva el efectivo si Stripe se cae y avisa el mínimo de tarjeta.
describe('B2C · pago en efectivo apagable', () => {
  const s = usarSuite();
  const dueno = () => apiRol(s.h, s.base, 'DUENO');
  const gerente = () => apiRol(s.h, s.base, 'GERENTE');
  const apagarEnDb = () =>
    s.h.prisma.tenant.update({ where: { id: s.base.tenant.id }, data: { aceptaEfectivo: false } });
  const info = () => request(s.h.app.getHttpServer()).get(`/public/tenants/${s.base.tenant.slug}`);

  async function sinPedidos() {
    await cederEventLoop();
    expect(await s.h.prisma.order.count()).toBe(0);
    expect(s.h.fakes.paymentIntentsCreate).not.toHaveBeenCalled();
  }

  describe('default y ajuste', () => {
    it('un negocio nuevo (y los existentes) acepta efectivo: GET /tenant/me y la tienda lo muestran encendido', async () => {
      expect((await dueno().get('/tenant/me').expect(200)).body.aceptaEfectivo).toBe(true);
      const pub = (await info().expect(200)).body;
      expect(pub.aceptaEfectivo).toBe(true);
      expect(pub.minimoTarjeta).toBe(10);
    });

    it('apagar sin cobros con tarjeta: 409 con el motivo, y el ajuste no cambia', async () => {
      const r = await dueno().patch('/tenant/me').send({ aceptaEfectivo: false }).expect(409);
      expect(r.body.message).toMatch(/activa los cobros con tarjeta/);
      expect((await s.h.prisma.tenant.findUniqueOrThrow({ where: { id: s.base.tenant.id } })).aceptaEfectivo).toBe(true);
    });

    it('apagar con cuenta de Stripe pero cobros no habilitados: 409', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id, false);
      await dueno().patch('/tenant/me').send({ aceptaEfectivo: false }).expect(409);
    });

    it('con tarjeta activa se apaga y se vuelve a encender; la tienda lo refleja', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      expect((await dueno().patch('/tenant/me').send({ aceptaEfectivo: false }).expect(200)).body.aceptaEfectivo).toBe(false);
      expect((await info().expect(200)).body.aceptaEfectivo).toBe(false);
      expect((await dueno().patch('/tenant/me').send({ aceptaEfectivo: true }).expect(200)).body.aceptaEfectivo).toBe(true);
    });

    it('encender siempre se permite, aunque no haya Stripe', async () => {
      await dueno().patch('/tenant/me').send({ aceptaEfectivo: true }).expect(200);
    });

    it('un valor que no es booleano: 400', async () => {
      await dueno().patch('/tenant/me').send({ aceptaEfectivo: 'no' }).expect(400);
    });

    it('solo el Admin: el Gerente recibe 403 en /tenant/me', async () => {
      await gerente().patch('/tenant/me').send({ aceptaEfectivo: false }).expect(403);
    });

    it('solo menudeo: en un negocio de otro tipo el ajuste se rechaza (400)', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await s.h.prisma.tenant.update({ where: { id: s.base.tenant.id }, data: { tipoStorefront: 'RETAIL_B2B' } });
      await dueno().patch('/tenant/me').send({ aceptaEfectivo: false }).expect(400);
    });
  });

  describe('checkout', () => {
    it('encendido (default): el efectivo y la tarjeta siguen como siempre', async () => {
      await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base)).expect(201);
    });

    it('apagado: el efectivo se rechaza con mensaje claro y código, sin crear pedido', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await apagarEnDb();
      const r = await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago: 'EFECTIVO' })).expect(409);
      expect(r.body).toMatchObject({
        message: 'Este negocio ya no acepta pago en efectivo. Elige pago con tarjeta para continuar.',
        code: 'EFECTIVO_NO_DISPONIBLE',
        statusCode: 409,
      });
      await sinPedidos();
    });

    it('apagado: el mismo carrito se puede enviar con tarjeta (el cliente con el checkout abierto no pierde nada)', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await apagarEnDb();
      const r = await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago: 'TARJETA' })).expect(201);
      expect(r.body.metodoPago).toBe('TARJETA');
      expect(r.body.clientSecret).toBeTruthy();
    });

    it('apagado y Stripe deja de estar activo: NO se reactiva el efectivo; ambos métodos se rechazan con SIN_METODOS_DE_PAGO', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await apagarEnDb();
      await conectarStripe(s.h.prisma, s.base.tenant.id, false); // el webhook de Stripe desactiva los cobros
      for (const metodoPago of ['EFECTIVO', 'TARJETA']) {
        const r = await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago })).expect(409);
        expect(r.body).toMatchObject({
          message: 'Por ahora este negocio no puede recibir pagos. Intenta más tarde.',
          code: 'SIN_METODOS_DE_PAGO',
        });
      }
      expect((await s.h.prisma.tenant.findUniqueOrThrow({ where: { id: s.base.tenant.id } })).aceptaEfectivo).toBe(false);
      expect((await info().expect(200)).body).toMatchObject({ aceptaEfectivo: false, aceptaTarjeta: false });
      await sinPedidos();
    });

    it('encendido y sin Stripe: el rechazo de tarjeta conserva su mensaje de siempre', async () => {
      const r = await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago: 'TARJETA' })).expect(409);
      expect(r.body.message).toBe('Este negocio no acepta pagos con tarjeta todavía');
      expect(r.body).not.toHaveProperty('code');
    });
  });

  describe('mínimo de tarjeta (solo con el efectivo apagado)', () => {
    // Café americano $45: un 80% de descuento deja el total en $9.00 (< $10.00 que Stripe permite en MXN).
    const descontar = (valor: number) =>
      seedPromocion(s.h.prisma, s.base.tenant.id, 'DESCUENTO_PRODUCTO', {
        productId: s.base.productoA.id,
        tipoDescuento: 'porcentaje',
        valor,
      });

    it('total bajo el mínimo: 400 con el monto mínimo, sin crear pedido fallido ni tocar Stripe', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await apagarEnDb();
      await descontar(80);
      const r = await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago: 'TARJETA' })).expect(400);
      expect(r.body).toMatchObject({
        message: 'Con tarjeta el pedido debe ser de al menos $10.00 MXN. Agrega algo más para continuar.',
        code: 'TOTAL_BAJO_MINIMO_TARJETA',
        minimo: 10,
      });
      await sinPedidos();
    });

    it('con el efectivo encendido el flujo de tarjeta no cambia: no se aplica el mínimo', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await descontar(80);
      await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago: 'TARJETA' })).expect(201);
      expect(s.h.fakes.paymentIntentsCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 900 }), expect.anything());
    });

    it('total exactamente en el mínimo se acepta', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await apagarEnDb();
      // 45 → 10.00 con un descuento fijo de 35
      await seedPromocion(s.h.prisma, s.base.tenant.id, 'DESCUENTO_PRODUCTO', {
        productId: s.base.productoA.id,
        tipoDescuento: 'monto',
        valor: 35,
      });
      await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago: 'TARJETA' })).expect(201);
    });

    it('total 0 (descuento total) con efectivo apagado: no lo cubre el aviso del mínimo; llega a Stripe con amount 0 como siempre', async () => {
      await conectarStripe(s.h.prisma, s.base.tenant.id);
      await apagarEnDb();
      await descontar(100);
      await postCheckout(s.h, s.base.tenant.slug, bodyCheckout(s.base, { metodoPago: 'TARJETA' }));
      expect(s.h.fakes.paymentIntentsCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 0 }), expect.anything());
    });
  });
});
