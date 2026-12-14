import { ConflictException } from '@nestjs/common';
import { InternalService } from '../internal/internal.service';
import { PublicService } from './public.service';

// Jueves 24 dic 2026, 12:00 CDMX.
const HOY = new Date('2026-12-24T18:00:00.000Z');

const dia = (nombre: string) => ({
  abierto: true,
  apertura: '09:00',
  cierre: '20:00',
  nombre,
});
const HORARIO = Object.fromEntries(
  [
    'lunes',
    'martes',
    'miercoles',
    'jueves',
    'viernes',
    'sabado',
    'domingo',
  ].map((d) => [d, dia(d)]),
);
const fila = (fecha: string, nota: string | null = null) => ({
  fecha: new Date(`${fecha}T00:00:00.000Z`),
  nota,
});

function prismaFalso(filas: unknown[], tipoStorefront = 'RETAIL_B2C') {
  return {
    tenant: {
      findUnique: jest.fn().mockResolvedValue({
        id: 't1',
        nombre: 'Tienda',
        tipoStorefront,
        horarioAtencion: HORARIO,
        anticipacionPickupMinutos: 0,
        anticipacionDomicilioMinutos: 0,
        diasMaxAgendarPickup: 7,
        diasMaxAgendarDomicilio: 7,
        facturacionModo: 'DESACTIVADO',
        aceptaEfectivo: true,
        stripeAccountId: 'acct_1',
        stripeChargesEnabled: true,
      }),
    },
    diaSinEntrega: { findMany: jest.fn().mockResolvedValue(filas) },
    product: { findMany: jest.fn() },
    order: { create: jest.fn() },
    $transaction: jest.fn(),
  };
}

function tienda(filas: unknown[], tipo?: string) {
  const prisma = prismaFalso(filas, tipo);
  const stripe = { client: { paymentIntents: { create: jest.fn() } } };
  const service = new PublicService(
    prisma as never,
    stripe as never,
    null as never,
    null as never,
    null as never,
  );
  return { prisma, stripe, service };
}

const pedido = (
  metodoPago: string,
  fechaEntrega: string,
  metodoEntrega = 'RECOGER',
) =>
  ({
    clienteNombre: 'Ana',
    clienteTelefono: '5511112222',
    items: [{ productId: 'p1', cantidad: 1 }],
    metodoPago,
    metodoEntrega,
    horaRecogidaTipo: 'HORA_ESPECIFICA',
    horaRecogida: '12:30',
    fechaEntrega,
  }) as never;

beforeAll(() => jest.useFakeTimers().setSystemTime(HOY));
afterAll(() => jest.useRealTimers());

describe('días cerrados en la tienda de menudeo', () => {
  for (const metodo of ['EFECTIVO', 'TRANSFERENCIA', 'TARJETA']) {
    it(`hoy cerrado: rechaza ${metodo} aunque sea para otra fecha, sin crear pedido ni cobro`, async () => {
      const { prisma, stripe, service } = tienda([
        fila('2026-12-24', 'Nochebuena'),
      ]);
      const error = (await service
        .createOrder('tienda', pedido(metodo, '2026-12-28'))
        .catch((e: unknown) => e)) as ConflictException;
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject({
        code: 'DIA_CERRADO',
        message:
          'Hoy estamos cerrados (Nochebuena). No estamos recibiendo pedidos.',
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(stripe.client.paymentIntents.create).not.toHaveBeenCalled();
    });
  }

  for (const entrega of ['RECOGER', 'DOMICILIO']) {
    it(`fecha futura cerrada: no se puede agendar (${entrega}) y no se llega a crear ni cobrar`, async () => {
      const { prisma, stripe, service } = tienda([
        fila('2026-12-25', 'Navidad'),
      ]);
      const error = (await service
        .createOrder('tienda', pedido('TARJETA', '2026-12-25', entrega))
        .catch((e: unknown) => e)) as ConflictException;
      expect(error.getResponse()).toMatchObject({
        code: 'DIA_CERRADO',
        message:
          'El viernes 25 de diciembre estamos cerrados (Navidad). Elige otra fecha.',
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(stripe.client.paymentIntents.create).not.toHaveBeenCalled();
    });
  }

  it('una fecha abierta pasa la validación de días cerrados (sigue con los productos)', async () => {
    const { prisma, service } = tienda([fila('2026-12-25')]);
    prisma.product.findMany.mockRejectedValue(new Error('llegó a productos'));
    await expect(
      service.createOrder('tienda', pedido('EFECTIVO', '2026-12-26')),
    ).rejects.toThrow('llegó a productos');
  });

  it('info pública: hoy cerrado → abierto=false con la nota', async () => {
    const { service } = tienda([
      fila('2026-12-24', 'Nochebuena'),
      fila('2026-12-25'),
    ]);
    await expect(service.getTenantInfo('tienda')).resolves.toMatchObject({
      abierto: false,
      diaCerradoHoy: { fecha: '2026-12-24', nota: 'Nochebuena' },
      diasCerrados: [{ fecha: '2026-12-24' }, { fecha: '2026-12-25' }],
    });
  });

  it('info pública: sin fechas (o quitada la de hoy) vuelve a abrir', async () => {
    const { service } = tienda([]);
    await expect(service.getTenantInfo('tienda')).resolves.toMatchObject({
      abierto: true,
      diaCerradoHoy: null,
    });
  });

  it('mayoreo no cambia: ni siquiera se consulta la lista', async () => {
    const { prisma, service } = tienda([fila('2026-12-24')], 'RETAIL_B2B');
    await expect(service.getTenantInfo('tienda')).resolves.toMatchObject({
      abierto: true,
      diasCerrados: [],
    });
    expect(prisma.diaSinEntrega.findMany).not.toHaveBeenCalled();
  });
});

describe('días cerrados en el bot', () => {
  const bot = (filas: unknown[], tipoStorefront: string) => {
    const prisma = prismaFalso(filas, tipoStorefront);
    const service = new InternalService(
      { get: () => 'http://localhost:3000' } as never,
      prisma as never,
    );
    return service.getBotConfig({
      id: 't1',
      slug: 's',
      nombre: 'N',
      tipoStorefront,
      horarioAtencion: HORARIO,
    } as never);
  };

  it('menudeo: recibe cerrado', async () => {
    await expect(
      bot([fila('2026-12-24', 'Nochebuena')], 'RETAIL_B2C'),
    ).resolves.toMatchObject({
      abierto: false,
      diaCerradoHoy: { nota: 'Nochebuena' },
    });
  });

  it('mayoreo: sin cambios', async () => {
    await expect(
      bot([fila('2026-12-24')], 'RETAIL_B2B'),
    ).resolves.toMatchObject({ abierto: true, diaCerradoHoy: null });
  });
});
