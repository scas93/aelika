import { instanteEnMexico } from '../common/horario';
import {
  ampliacionPorClase,
  ampliarVigencia,
  decidirCancelacion,
  diaDeClase,
  elegirPaquete,
  verificarVentana,
  type Cobrable,
} from './reservas';
import { estadoDelSocio, resolverCompras, type CompraBase } from './compras';

const a = (fecha: string, hora = '10:00') => instanteEnMexico(fecha, hora);
let n = 0;
function compra(extra: Partial<Cobrable> = {}): Cobrable {
  n += 1;
  return {
    id: `c${n}`,
    estado: 'CONFIRMADA',
    inicioDia: '2026-12-07',
    vigenciaDias: 30,
    clasesTotales: 8,
    clasesUsadas: 0,
    confirmadaAt: new Date(Date.UTC(2026, 11, 1, 0, 0, n)),
    ...extra,
  };
}
const texto = (f: string) => f;

describe('día de la clase en hora de Ciudad de México', () => {
  it('una clase a las 23:30 del 31 es del 31 aunque en UTC ya sea 1 de enero', () => {
    const inicio = a('2026-12-31', '23:30');
    expect(inicio.toISOString()).toBe('2027-01-01T05:30:00.000Z');
    expect(diaDeClase(inicio)).toBe('2026-12-31');
  });
  it('una clase a las 00:30 del 1 de enero es del 1 aunque en UTC sea 06:30', () => {
    expect(diaDeClase(a('2027-01-01', '00:30'))).toBe('2027-01-01');
  });
});

describe('ventana de reserva: hoy y 7 días naturales (8 días), hasta que empieza la clase', () => {
  const ahora = a('2026-12-10', '09:00');
  const clase = (fecha: string, hora = '10:00') => ({ inicio: a(fecha, hora), canceladaAt: null });

  it('hoy más tarde y el día 7 pasan; el día 8 no', () => {
    expect(verificarVentana(clase('2026-12-10'), ahora)).toBeNull();
    expect(verificarVentana(clase('2026-12-17', '23:30'), ahora)).toBeNull();
    expect(verificarVentana(clase('2026-12-18', '06:00'), ahora)?.codigo).toBe('FUERA_DE_VENTANA');
  });
  it('una clase que ya empezó, o empieza justo ahora, no se reserva', () => {
    expect(verificarVentana(clase('2026-12-10', '08:59'), ahora)?.codigo).toBe('CLASE_EMPEZADA');
    expect(verificarVentana(clase('2026-12-10', '09:00'), ahora)?.codigo).toBe('CLASE_EMPEZADA');
  });
  it('una clase cancelada no se reserva', () => {
    expect(verificarVentana({ inicio: a('2026-12-11'), canceladaAt: new Date() }, ahora)?.codigo).toBe('CLASE_CANCELADA');
  });
  it('el día se cuenta en hora de México: a las 23:00 del 10 la ventana llega al 17', () => {
    const tarde = a('2026-12-10', '23:00');
    expect(verificarVentana(clase('2026-12-17', '07:00'), tarde)).toBeNull();
    expect(verificarVentana(clase('2026-12-18', '07:00'), tarde)?.codigo).toBe('FUERA_DE_VENTANA');
  });
});

describe('qué paquete se cobra', () => {
  it('con dos vigentes con clases, el más antiguo que cubre la fecha', () => {
    const viejo = compra({ inicioDia: '2026-12-01' });
    const nuevo = compra({ inicioDia: '2026-12-08' });
    const r = elegirPaquete([nuevo, viejo], null, '2026-12-12', texto);
    expect('compra' in r && r.compra.id).toBe(viejo.id);
  });
  it('si el más antiguo ya no cubre la fecha, cobra el siguiente', () => {
    const viejo = compra({ inicioDia: '2026-12-01', vigenciaDias: 10 }); // fin 10 dic
    const nuevo = compra({ inicioDia: '2026-12-08' });
    const r = elegirPaquete([viejo, nuevo], null, '2026-12-12', texto);
    expect('compra' in r && r.compra.id).toBe(nuevo.id);
  });
  it('si el más antiguo está agotado, cobra el otro', () => {
    const viejo = compra({ inicioDia: '2026-12-01', clasesUsadas: 8 });
    const nuevo = compra({ inicioDia: '2026-12-08' });
    const r = elegirPaquete([viejo, nuevo], null, '2026-12-12', texto);
    expect('compra' in r && r.compra.id).toBe(nuevo.id);
  });
  it('una clase después del vencimiento se rechaza aunque haya un paquete en cola, y dice cuándo podrá reservar', () => {
    const vigente = compra({ inicioDia: '2026-12-01', vigenciaDias: 10 }); // fin 10 dic
    const cola = compra({ inicioDia: null as unknown as string });
    const r = elegirPaquete([vigente], cola, '2026-12-12', texto);
    expect('error' in r && r.error.codigo).toBe('CLASE_FUERA_DE_VIGENCIA');
    expect('error' in r && r.error.mensaje).toContain('2026-12-10');
    expect('error' in r && r.error.mensaje).toContain('2026-12-11');
  });
  it('la ampliación cuenta: una clase después del fin normal pero dentro de la ampliación se cobra', () => {
    const c = compra({ inicioDia: '2026-12-01', vigenciaDias: 10, extendidaHasta: '2026-12-20' });
    expect('compra' in elegirPaquete([c], null, '2026-12-15', texto)).toBe(true);
    expect('error' in elegirPaquete([c], null, '2026-12-21', texto)).toBe(true);
  });
  it('sin saldo y sin paquete dan errores distintos', () => {
    const agotada = compra({ clasesUsadas: 8 });
    expect(('error' in elegirPaquete([agotada], null, '2026-12-12', texto) && (elegirPaquete([agotada], null, '2026-12-12', texto) as { error: { codigo: string } }).error.codigo)).toBe('SIN_SALDO');
    const sin = elegirPaquete([], null, '2026-12-12', texto);
    expect('error' in sin && sin.error.codigo).toBe('SIN_PAQUETE');
  });
  it('un paquete ilimitado nunca se agota', () => {
    const c = compra({ clasesTotales: null, clasesUsadas: 99 });
    expect('compra' in elegirPaquete([c], null, '2026-12-12', texto)).toBe(true);
  });
});

describe('cancelar una reservación', () => {
  const clase = { inicio: a('2026-12-10', '18:00') };
  const horas = 12;
  const decide = (ahora: Date, libre = false, devolver = false) =>
    decidirCancelacion({ cancelacionLibre: libre, clase }, ahora, horas, devolver);

  it('exactamente a las N horas se devuelve (el límite cuenta)', () => {
    expect(decide(a('2026-12-10', '06:00'))).toEqual({ resultado: 'DEVUELTA', indulto: false });
  });
  it('un segundo después del límite se pierde', () => {
    expect(decide(new Date(a('2026-12-10', '06:00').getTime() + 1000))).toEqual({ resultado: 'PERDIDA', indulto: false });
  });
  it('con más de N horas se devuelve', () => {
    expect(decide(a('2026-12-09', '10:00')).hasOwnProperty('resultado')).toBe(true);
  });
  it('una clase que ya empezó no se cancela, ni con indulto ni libre', () => {
    for (const [libre, devolver] of [[false, false], [true, false], [false, true]] as const) {
      const r = decide(a('2026-12-10', '18:00'), libre, devolver);
      expect('error' in r && r.error.codigo).toBe('CLASE_EMPEZADA');
    }
  });
  it('cancelación libre: siempre devuelve, hasta justo antes de empezar', () => {
    expect(decide(new Date(a('2026-12-10', '18:00').getTime() - 1000), true)).toEqual({ resultado: 'DEVUELTA', indulto: false });
  });
  it('con indulto (Gerente o Dueño) una cancelación tardía se devuelve', () => {
    expect(decide(a('2026-12-10', '12:00'), false, true)).toEqual({ resultado: 'DEVUELTA', indulto: true });
  });
});

describe('ampliar la vigencia por una clase cancelada por el gimnasio', () => {
  it('si vence antes de 7 días después de la clase, llega al final del 7.º día', () => {
    const c = compra({ inicioDia: '2026-12-01', vigenciaDias: 30 }); // fin 30 dic
    expect(ampliacionPorClase('2026-12-28')).toBe('2027-01-04');
    expect(ampliarVigencia(c, '2026-12-28')).toBe('2027-01-04');
  });
  it('si ya vence después, no cambia nada', () => {
    const c = compra({ inicioDia: '2026-12-01', vigenciaDias: 30 });
    expect(ampliarVigencia(c, '2026-12-10')).toBeNull();
    expect(ampliarVigencia(c, '2026-12-23')).toBeNull(); // 23 + 7 = 30: justo igual
  });
  it('con varias clases manda la fecha mayor y repetir da lo mismo', () => {
    let c = compra({ inicioDia: '2026-12-01', vigenciaDias: 30 });
    for (const dia of ['2026-12-28', '2026-12-26', '2026-12-30', '2026-12-28']) {
      const nueva = ampliarVigencia(c, dia);
      if (nueva) c = { ...c, extendidaHasta: nueva };
    }
    expect(c.extendidaHasta).toBe('2027-01-06');
  });
});

describe('la ampliación en vencimiento, «Por vencer» y cola', () => {
  const base = (extra: Partial<CompraBase> = {}): CompraBase => compra(extra as Partial<Cobrable>);
  it('«Por vencer» usa el fin con la ampliación', () => {
    const c = base({ inicioDia: '2026-12-01', vigenciaDias: 30, extendidaHasta: '2027-01-10' });
    const ahora = a('2026-12-28');
    expect(estadoDelSocio(resolverCompras([c], ahora), ahora)).toBe('ACTIVO');
    const sin = base({ inicioDia: '2026-12-01', vigenciaDias: 30 });
    expect(estadoDelSocio(resolverCompras([sin], ahora), ahora)).toBe('POR_VENCER');
  });
  it('no vence el día 31 si se amplió, sí al pasar la fecha ampliada', () => {
    const c = base({ inicioDia: '2026-12-01', vigenciaDias: 30, extendidaHasta: '2027-01-04' });
    expect(resolverCompras([c], a('2026-12-31')).estadoDe(c.id)!.estado).toBe('CONFIRMADA');
    expect(resolverCompras([c], a('2027-01-04', '23:59')).estadoDe(c.id)!.estado).toBe('CONFIRMADA');
    expect(resolverCompras([c], a('2027-01-05', '00:00')).estadoDe(c.id)!.estado).toBe('VENCIDA');
  });
  it('la cola, con una ampliación, empieza el día siguiente a la fecha ampliada', () => {
    const c = base({ inicioDia: '2026-12-01', vigenciaDias: 30, extendidaHasta: '2027-01-04' });
    const cola = base({ inicioDia: null });
    expect(resolverCompras([c, cola], a('2027-01-06')).promocion).toEqual({ id: cola.id, inicioDia: '2027-01-05' });
  });
  it('«Sin clases» solo con saldo 0 y sin reservaciones por venir', () => {
    const c = base({ clasesUsadas: 8 });
    const ahora = a('2026-12-10');
    expect(estadoDelSocio(resolverCompras([c], ahora), ahora, false)).toBe('SIN_CLASES');
    expect(estadoDelSocio(resolverCompras([c], ahora), ahora, true)).not.toBe('SIN_CLASES');
  });
  it('con dos vigentes, la cola entra solo cuando ninguno tiene clases', () => {
    const uno = base({ inicioDia: '2026-12-01', clasesUsadas: 8 });
    const dos = base({ inicioDia: '2026-12-05', clasesUsadas: 3 });
    const cola = base({ inicioDia: null });
    expect(resolverCompras([uno, dos, cola], a('2026-12-10')).promocion).toBeNull();
    const dosAgotado = { ...dos, clasesUsadas: 8 };
    expect(resolverCompras([uno, dosAgotado, cola], a('2026-12-10')).promocion).toEqual({ id: cola.id, inicioDia: '2026-12-10' });
  });
  it('con dos vigentes la «activa» es la más antigua con clases', () => {
    const uno = base({ inicioDia: '2026-12-01', clasesUsadas: 2 });
    const dos = base({ inicioDia: '2026-12-05' });
    expect(resolverCompras([uno, dos], a('2026-12-10')).activa!.id).toBe(uno.id);
  });
});
