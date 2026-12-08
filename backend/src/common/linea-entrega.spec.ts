import { construirLineaEntrega, fechaCortaEs } from './linea-entrega';

// Lunes 7 dic 2026, 18:14 CDMX (UTC-6) = 00:14 UTC del 8.
const AHORA = new Date('2026-12-08T00:14:00.000Z');
const base = {
  metodoEntrega: 'RECOGER' as const,
  horaRecogidaTipo: 'HORA_ESPECIFICA' as const,
  horaRecogida: '08:30',
  fechaEntrega: '2026-12-07' as string | null,
  createdAt: AHORA,
};

describe('construirLineaEntrega', () => {
  it('pickup de hoy: HOY + fecha + hora (la fecha aparece también hoy)', () => {
    expect(construirLineaEntrega(base, AHORA)).toBe('Recoge: HOY lun 7 dic, 08:30');
  });

  it('domicilio para mañana', () => {
    expect(construirLineaEntrega({ ...base, metodoEntrega: 'DOMICILIO', fechaEntrega: '2026-12-08' }, AHORA)).toBe(
      'Entrega a domicilio: MAÑANA mar 8 dic, 08:30',
    );
  });

  it('fecha futura: sin HOY ni MAÑANA', () => {
    expect(construirLineaEntrega({ ...base, fechaEntrega: '2026-12-10', horaRecogida: '12:00' }, AHORA)).toBe(
      'Recoge: jue 10 dic, 12:00',
    );
  });

  it('lo antes posible: método + "lo antes posible"', () => {
    const lap = { ...base, horaRecogidaTipo: 'LO_ANTES_POSIBLE' as const, horaRecogida: null, fechaEntrega: null };
    expect(construirLineaEntrega(lap, AHORA)).toBe('Recoge: lo antes posible');
    expect(construirLineaEntrega({ ...lap, metodoEntrega: 'DOMICILIO' }, AHORA)).toBe('Entrega a domicilio: lo antes posible');
  });

  it('sin fecha guardada: toma el día de creación (en hora de CDMX, no UTC)', () => {
    // createdAt = 07/12 18:14 CDMX, que en UTC ya es el 8.
    expect(construirLineaEntrega({ ...base, fechaEntrega: null }, AHORA)).toBe('Recoge: HOY lun 7 dic, 08:30');
  });

  it('HOY/MAÑANA se calculan al generar el mensaje, no al crear el pedido', () => {
    const creado = new Date('2026-12-07T20:00:00.000Z');
    const despues = new Date('2026-12-08T18:00:00.000Z'); // martes 8, 12:00 CDMX
    const entrega = { ...base, fechaEntrega: '2026-12-08', createdAt: creado };
    expect(construirLineaEntrega(entrega, creado)).toBe('Recoge: MAÑANA mar 8 dic, 08:30');
    expect(construirLineaEntrega(entrega, despues)).toBe('Recoge: HOY mar 8 dic, 08:30');
  });

  it('cambio de mes y de año', () => {
    const ahora = new Date('2026-12-31T18:00:00.000Z');
    expect(construirLineaEntrega({ ...base, fechaEntrega: '2027-01-01' }, ahora)).toBe('Recoge: MAÑANA vie 1 ene, 08:30');
  });

  it('fechaCortaEs', () => {
    expect(fechaCortaEs('2026-09-30')).toBe('mié 30 sep');
    expect(fechaCortaEs('2026-12-12')).toBe('sáb 12 dic');
  });
});
