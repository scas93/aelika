import { fechasDeSerie, ultimoDia, type Periodo } from './series';

describe('series de clases', () => {
  it.each<[string, Periodo, string]>([
    ['2026-10-05', 'UNA_SEMANA', '2026-10-11'],
    ['2026-10-05', 'DOS_SEMANAS', '2026-10-18'],
    ['2026-10-05', 'UN_MES', '2026-11-04'],
    ['2026-10-05', 'DOS_MESES', '2026-12-04'],
    ['2026-12-16', 'UN_MES', '2027-01-15'],
    ['2026-10-01', 'UN_MES', '2026-10-31'],
    // El mismo día no existe en el mes de destino: termina con el mes.
    ['2027-01-31', 'UN_MES', '2027-02-28'],
    ['2027-01-29', 'UN_MES', '2027-02-28'],
    ['2027-01-28', 'UN_MES', '2027-02-27'],
    ['2026-12-31', 'DOS_MESES', '2027-02-28'],
    ['2028-01-31', 'UN_MES', '2028-02-29'],
  ])('%s + %s termina el %s', (inicio, periodo, fin) => {
    expect(ultimoDia(inicio, periodo)).toBe(fin);
  });

  it('solo los días elegidos y nunca una hora que ya pasó (hora de México)', () => {
    // Miércoles 30 de septiembre, 10:00 en Ciudad de México.
    const ahora = new Date('2026-09-30T16:00:00.000Z');
    expect(
      fechasDeSerie(
        { dias: [3], hora: '08:00' },
        '2026-09-30',
        '2026-10-14',
        ahora,
      ),
    ).toEqual(['2026-10-07', '2026-10-14']);
  });
});
