import { PublicService } from './public.service';

// Lunes 7 dic 2026, 18:14 CDMX (UTC-6).
const AHORA = new Date('2026-12-08T00:14:00.000Z');

function orden(over: Record<string, unknown> = {}, detalle: Record<string, unknown> = {}, items?: unknown[]) {
  return {
    id: 'o1',
    folio: '18',
    clienteNombre: 'Ana',
    clienteTelefono: '+52 55 1111 2222',
    metodoPago: 'EFECTIVO',
    estadoPago: 'PAGADO',
    notas: null,
    descuentoTotal: '0',
    total: '310',
    createdAt: AHORA,
    items: items ?? [
      { productId: null, nombreProducto: 'Blondie de Lotus', precioUnitario: '38', cantidad: 1, nota: null, modificadores: [] },
    ],
    detalleB2c: {
      horaRecogidaTipo: 'HORA_ESPECIFICA',
      horaRecogida: '08:30',
      fechaEntrega: '2026-12-08',
      metodoEntrega: 'RECOGER',
      puntoEnvioId: null,
      direccionCalle: null,
      direccionNumero: null,
      direccionColonia: null,
      direccionReferencias: null,
      notasDescuento: null,
      ...detalle,
    },
    ...over,
  };
}

function recibo(o: ReturnType<typeof orden>, punto?: string, ahora: Date = AHORA): string {
  const servicio = new PublicService(null as never, null as never, null as never, null as never, null as never);
  return (servicio as any).construirReciboPedidoRecibido('Alekka', o, new Map(), punto, ahora);
}

describe('recibo de Telegram: línea de entrega', () => {
  it('pickup de hoy: HOY + fecha + hora', () => {
    expect(recibo(orden({}, { fechaEntrega: '2026-12-07' }))).toContain('\nRecoge: HOY lun 7 dic, 08:30\n');
  });

  it('pickup para mañana (pedido #18: recibido el 07/12, pickup el 8)', () => {
    const texto = recibo(orden());
    expect(texto).toContain('\nRecoge: MAÑANA mar 8 dic, 08:30\n');
    expect(texto).not.toContain('Llega en');
    expect(texto).toContain('Recibido: 07/12/2026 18:14');
  });

  it('fecha futura: sin HOY ni MAÑANA', () => {
    expect(recibo(orden({}, { fechaEntrega: '2026-12-10', horaRecogida: '12:00' }))).toContain('\nRecoge: jue 10 dic, 12:00\n');
  });

  it('domicilio: método, punto de envío, dirección y referencias', () => {
    const texto = recibo(
      orden({}, {
        metodoEntrega: 'DOMICILIO',
        puntoEnvioId: 'p1',
        direccionCalle: 'Calle Roble',
        direccionNumero: '12',
        direccionColonia: 'Del Valle',
        direccionReferencias: 'Portón verde',
      }),
      'Zona Centro',
    );
    expect(texto).toContain(
      '\nEntrega a domicilio: MAÑANA mar 8 dic, 08:30\nPunto de envío: Zona Centro\nDirección: Calle Roble 12, Del Valle\nReferencias: Portón verde\n',
    );
  });

  it('domicilio sin punto ni dirección: solo la línea de entrega', () => {
    const texto = recibo(orden({}, { metodoEntrega: 'DOMICILIO' }));
    expect(texto).toContain('Entrega a domicilio: MAÑANA mar 8 dic, 08:30');
    expect(texto).not.toMatch(/Punto de envío|Dirección/);
  });

  it('pickup no imprime punto ni dirección aunque existan', () => {
    expect(recibo(orden({}, { direccionCalle: 'X', direccionNumero: '1', direccionColonia: 'Y' }), 'Zona')).not.toMatch(
      /Punto de envío|Dirección/,
    );
  });

  it('lo antes posible: método + "lo antes posible"', () => {
    const lap = { horaRecogidaTipo: 'LO_ANTES_POSIBLE', horaRecogida: null, fechaEntrega: null };
    expect(recibo(orden({}, lap))).toContain('\nRecoge: lo antes posible\n');
    expect(recibo(orden({}, { ...lap, metodoEntrega: 'DOMICILIO' }))).toContain('\nEntrega a domicilio: lo antes posible\n');
  });

  it('sin fecha guardada: toma el día de creación', () => {
    expect(recibo(orden({}, { fechaEntrega: null }))).toContain('\nRecoge: HOY lun 7 dic, 08:30\n');
  });

  it('HOY/MAÑANA al generar el mensaje: con tarjeta puede salir días después', () => {
    const despues = new Date('2026-12-08T18:00:00.000Z'); // martes 8, 12:00 CDMX
    expect(recibo(orden({ metodoPago: 'TARJETA', estadoPago: 'PAGADO' }), undefined, despues)).toContain('\nRecoge: HOY mar 8 dic, 08:30\n');
  });

  it('mismo resultado en efectivo, transferencia y tarjeta (solo cambia el indicador de pago)', () => {
    const linea = (t: string) => t.split('\n').find((l) => l.startsWith('Recoge:'));
    const textos = [
      recibo(orden({ metodoPago: 'EFECTIVO' })),
      recibo(orden({ metodoPago: 'TRANSFERENCIA' })),
      recibo(orden({ metodoPago: 'TARJETA', estadoPago: 'PAGADO' })),
    ];
    expect(new Set(textos.map(linea)).size).toBe(1);
    expect(textos[2]).toContain('✅ PAGADO CON TARJETA');
  });
});

describe('recibo de Telegram: precio por línea con modificadores', () => {
  const blondie = (cantidad: number) => [
    {
      productId: null,
      nombreProducto: 'Blondie de Lotus',
      precioUnitario: '38',
      cantidad,
      nota: null,
      modificadores: [{ nombreGrupo: 'Presentación', nombre: '10 Piezas', precioAdicional: '272' }],
    },
  ];

  it('el c/u incluye los extras: cantidad × c/u = importe de la línea', () => {
    const texto = recibo(orden({ total: '310' }, {}, blondie(1)));
    expect(texto).toContain('1x Blondie de Lotus - $310.00 c/u = $310.00');
    expect(texto).toContain('   Presentación: 10 Piezas');
  });

  it('cantidad mayor a 1', () => {
    expect(recibo(orden({ total: '620' }, {}, blondie(2)))).toContain('2x Blondie de Lotus - $310.00 c/u = $620.00');
  });

  it('varios modificadores con costo y uno gratis', () => {
    const items = [
      {
        productId: null,
        nombreProducto: 'Café',
        precioUnitario: '45',
        cantidad: 2,
        nota: null,
        modificadores: [
          { nombreGrupo: 'Tamaño', nombre: 'Grande', precioAdicional: '30' },
          { nombreGrupo: 'Extras', nombre: 'Shot', precioAdicional: '10.5' },
          { nombreGrupo: 'Leche', nombre: 'Entera', precioAdicional: '0' },
        ],
      },
    ];
    expect(recibo(orden({ total: '171' }, {}, items))).toContain('2x Café - $85.50 c/u = $171.00');
  });

  it('sin modificadores no cambia nada', () => {
    expect(recibo(orden({ total: '45' }, {}, [
      { productId: null, nombreProducto: 'Café', precioUnitario: '45', cantidad: 1, nota: null, modificadores: [] },
    ]))).toContain('1x Café - $45.00 c/u = $45.00');
  });
});
