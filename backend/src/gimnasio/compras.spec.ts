import { instanteEnMexico } from '../common/horario';
import {
  decidirCompra,
  diasRestantes,
  estadoDelSocio,
  finDia,
  resolverCompras,
  venceAt,
  type CompraBase,
} from './compras';

let n = 0;
/** Compras de prueba: `confirmadaAt` crece para conservar el orden. */
function compra(extra: Partial<CompraBase> = {}): CompraBase {
  n += 1;
  return {
    id: `c${n}`,
    estado: 'CONFIRMADA',
    inicioDia: '2026-12-07',
    vigenciaDias: 30,
    clasesTotales: 12,
    clasesUsadas: 0,
    confirmadaAt: new Date(Date.UTC(2026, 11, 1, 0, 0, n)),
    ...extra,
  };
}
const a = (fecha: string, hora = '10:00') => instanteEnMexico(fecha, hora);
const estado = (compras: CompraBase[], ahora: Date) =>
  estadoDelSocio(resolverCompras(compras, ahora), ahora);

describe('vigencia: el día de activación es el día 1 y vence al final del día 30', () => {
  it('activado el 7 de diciembre, el último día es el 5 de enero', () => {
    expect(finDia('2026-12-07', 30)).toBe('2027-01-05');
  });

  it('a las 23:59:59 del 5 de enero sigue vigente y a las 00:00 del 6 ya venció', () => {
    const c = compra({ inicioDia: '2026-12-07' });
    expect(venceAt('2026-12-07', 30).getTime()).toBe(a('2027-01-06', '00:00').getTime());
    const antes = new Date(a('2027-01-06', '00:00').getTime() - 1000);
    expect(resolverCompras([c], antes).estadoDe(c.id)!.estado).toBe('CONFIRMADA');
    expect(resolverCompras([c], a('2027-01-06', '00:00')).estadoDe(c.id)!.estado).toBe(
      'VENCIDA',
    );
  });

  it('cuenta los días restantes con hoy incluido', () => {
    expect(diasRestantes('2027-01-05', '2027-01-05')).toBe(1);
    expect(diasRestantes('2027-01-05', '2026-12-30')).toBe(7);
    expect(diasRestantes('2027-01-05', '2026-12-29')).toBe(8);
  });
});

describe('estado del socio', () => {
  it('sin compras es «Sin paquete»', () => {
    expect(estado([], a('2026-12-10'))).toBe('SIN_PAQUETE');
  });

  it('solo compras deshechas o anuladas también es «Sin paquete»', () => {
    const ahora = a('2026-12-10');
    expect(
      estado([compra({ estado: 'DESHECHA' }), compra({ estado: 'ANULADA' })], ahora),
    ).toBe('SIN_PAQUETE');
  });

  it('«Activo» hasta el 29 de diciembre y «Por vencer» desde el 30', () => {
    const c = compra({ inicioDia: '2026-12-07' });
    expect(estado([c], a('2026-12-29'))).toBe('ACTIVO');
    expect(estado([c], a('2026-12-30'))).toBe('POR_VENCER');
    expect(estado([c], a('2027-01-05', '23:59'))).toBe('POR_VENCER');
  });

  it('«Vencido» desde el 6 de enero', () => {
    expect(estado([compra({ inicioDia: '2026-12-07' })], a('2027-01-06', '00:00'))).toBe(
      'VENCIDO',
    );
  });

  it('con 0 clases es «Sin clases», aunque también esté por vencer', () => {
    const c = compra({ clasesUsadas: 12 });
    expect(estado([c], a('2026-12-10'))).toBe('SIN_CLASES');
    expect(estado([c], a('2026-12-31'))).toBe('SIN_CLASES');
  });

  it('un paquete ilimitado nunca queda «Sin clases»', () => {
    const c = compra({ clasesTotales: null, clasesUsadas: 500 });
    expect(estado([c], a('2026-12-10'))).toBe('ACTIVO');
  });

  it('con una compra vigente, una vencida anterior no lo hace «Vencido»', () => {
    const vieja = compra({ inicioDia: '2026-10-01' });
    const nueva = compra({ inicioDia: '2026-12-07' });
    expect(estado([vieja, nueva], a('2026-12-10'))).toBe('ACTIVO');
  });

  it('una compra deshecha o anulada no cuenta aunque sea reciente', () => {
    const vencida = compra({ inicioDia: '2026-10-01' });
    const anulada = compra({ estado: 'ANULADA', inicioDia: '2026-12-07' });
    expect(estado([vencida, anulada], a('2026-12-10'))).toBe('VENCIDO');
  });
});

describe('qué pasa con una compra nueva', () => {
  const ahora = a('2026-12-10');
  const decide = (compras: CompraBase[]) =>
    decidirCompra(resolverCompras(compras, ahora), ahora);

  it('sin paquete: se activa hoy', () => {
    expect(decide([])).toEqual({ tipo: 'ACTIVAR', inicioDia: '2026-12-10' });
  });

  it('con un activo vigente: queda en cola', () => {
    expect(decide([compra()])).toEqual({ tipo: 'COLA' });
  });

  it('con activo y cola: se rechaza', () => {
    expect(decide([compra(), compra({ inicioDia: null })])).toEqual({
      tipo: 'RECHAZAR',
    });
  });

  it('con el activo vencido: se activa hoy', () => {
    expect(decide([compra({ inicioDia: '2026-10-01' })])).toEqual({
      tipo: 'ACTIVAR',
      inicioDia: '2026-12-10',
    });
  });

  it('con el activo en 0 clases: se activa hoy y no espera a que venza', () => {
    expect(decide([compra({ clasesUsadas: 12 })])).toEqual({
      tipo: 'ACTIVAR',
      inicioDia: '2026-12-10',
    });
  });

  it('las deshechas y anuladas no bloquean la compra', () => {
    expect(decide([compra({ estado: 'DESHECHA' }), compra({ estado: 'ANULADA' })])).toEqual(
      { tipo: 'ACTIVAR', inicioDia: '2026-12-10' },
    );
  });
});

describe('la cola entra sola, sin proceso programado', () => {
  it('mientras el activo vive, la cola espera y dice cuándo empieza como máximo', () => {
    const activa = compra({ inicioDia: '2026-12-07' });
    const cola = compra({ inicioDia: null });
    const res = resolverCompras([activa, cola], a('2026-12-20'));
    expect(res.promocion).toBeNull();
    expect(res.enCola?.id).toBe(cola.id);
    expect(res.estadoDe(cola.id)).toMatchObject({ estado: 'EN_COLA', inicioDia: null });
  });

  it('cuando el activo vence, la cola empieza el día siguiente a su último día', () => {
    const activa = compra({ inicioDia: '2026-12-07' });
    const cola = compra({ inicioDia: null });
    const res = resolverCompras([activa, cola], a('2027-01-06', '00:00'));
    expect(res.promocion).toEqual({ id: cola.id, inicioDia: '2027-01-06' });
    expect(res.activa?.id).toBe(cola.id);
    expect(res.estadoDe(cola.id)).toMatchObject({
      estado: 'CONFIRMADA',
      inicioDia: '2027-01-06',
      finDia: '2027-02-04',
    });
    expect(res.estadoDe(activa.id)!.estado).toBe('VENCIDA');
  });

  it('si pasó mucho tiempo, la cola también puede estar vencida', () => {
    const activa = compra({ inicioDia: '2026-12-07' });
    const cola = compra({ inicioDia: null });
    const res = resolverCompras([activa, cola], a('2027-03-01'));
    expect(res.estadoDe(cola.id)!.estado).toBe('VENCIDA');
    expect(res.activa).toBeNull();
    expect(estadoDelSocio(res, a('2027-03-01'))).toBe('VENCIDO');
  });

  it('cuando el activo se agota antes de vencer, la cola empieza hoy', () => {
    const activa = compra({ inicioDia: '2026-12-07', clasesUsadas: 12 });
    const cola = compra({ inicioDia: null });
    const res = resolverCompras([activa, cola], a('2026-12-15'));
    expect(res.promocion).toEqual({ id: cola.id, inicioDia: '2026-12-15' });
    expect(res.activa?.id).toBe(cola.id);
  });
});

describe('el saldo vive en cada compra (el modelo ya prevé la etapa 3)', () => {
  it('una compra anterior sin vencer sigue existiendo aunque haya otra activa', () => {
    const anterior = compra({ inicioDia: '2026-12-01', clasesUsadas: 12 });
    const nueva = compra({ inicioDia: '2026-12-10' });
    const res = resolverCompras([anterior, nueva], a('2026-12-12'));
    expect(res.activa?.id).toBe(nueva.id);
    expect(res.estadoDe(anterior.id)!.estado).toBe('CONFIRMADA');
  });
});
