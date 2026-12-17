import { instanteEnMexico } from '../common/horario';
import {
  contar,
  corteDeLista,
  diaPermitido,
  estadoDeLista,
  exigirListaAbierta,
  exigirPuedeCerrar,
  listaCerrada,
  marcaEfectiva,
  primeraTresAmDespuesDe,
  type ClaseConLista,
} from './lista';

const mx = (f: string, h: string) => instanteEnMexico(f, h);
const clase = (inicio: Date, extra: Partial<ClaseConLista> = {}): ClaseConLista => ({
  inicio,
  canceladaAt: null,
  listaCerradaAt: null,
  listaReabiertaAt: null,
  ...extra,
});

describe('corte de las 3 am (CDMX)', () => {
  it('una clase de las 18:00 cierra a las 03:00 del día siguiente', () => {
    expect(corteDeLista(clase(mx('2026-12-10', '18:00')))).toEqual(mx('2026-12-11', '03:00'));
  });
  it('una clase de la 01:00 sigue abierta hasta las 03:00 del día siguiente (no ese mismo día)', () => {
    const c = clase(mx('2026-12-10', '01:00'));
    expect(corteDeLista(c)).toEqual(mx('2026-12-11', '03:00'));
    expect(listaCerrada(c, mx('2026-12-10', '03:30'))).toBe(false);
    expect(listaCerrada(c, mx('2026-12-11', '03:00'))).toBe(true);
  });
  it('una clase de las 23:30 usa el día de México aunque en UTC ya sea otro', () => {
    expect(corteDeLista(clase(mx('2026-12-31', '23:30')))).toEqual(mx('2027-01-01', '03:00'));
  });
  it('al reabrir pasado el corte, manda la primera 3 am posterior a reabrir', () => {
    const c = clase(mx('2026-12-10', '18:00'), { listaReabiertaAt: mx('2026-12-14', '10:00') });
    expect(corteDeLista(c)).toEqual(mx('2026-12-15', '03:00'));
  });
  it('al reabrir de madrugada antes del corte original, manda el original', () => {
    const c = clase(mx('2026-12-10', '18:00'), { listaReabiertaAt: mx('2026-12-11', '01:00') });
    expect(corteDeLista(c)).toEqual(mx('2026-12-11', '03:00'));
  });
  it('al reabrir pasadas las 3 am del mismo día, cierra a las 3 am siguientes', () => {
    expect(primeraTresAmDespuesDe(mx('2026-12-11', '03:00'))).toEqual(mx('2026-12-12', '03:00'));
    expect(primeraTresAmDespuesDe(mx('2026-12-11', '02:59'))).toEqual(mx('2026-12-11', '03:00'));
  });
});

describe('estado y permisos de la lista', () => {
  const c = clase(mx('2026-12-10', '18:00'));
  it('se marca desde 1 hora antes (el límite exacto cuenta)', () => {
    expect(estadoDeLista(c, mx('2026-12-10', '16:59'))).toBe('NO_ABIERTA');
    expect(estadoDeLista(c, mx('2026-12-10', '17:00'))).toBe('ABIERTA');
    expect(exigirListaAbierta(c, mx('2026-12-10', '16:59'))?.codigo).toBe('LISTA_NO_ABIERTA');
    expect(exigirListaAbierta(c, mx('2026-12-10', '17:00'))).toBeNull();
  });
  it('cerrar a mano solo cuando la clase ya empezó', () => {
    expect(exigirPuedeCerrar(c, mx('2026-12-10', '17:30'))?.codigo).toBe('CLASE_NO_EMPIEZA');
    expect(exigirPuedeCerrar(c, mx('2026-12-10', '18:00'))).toBeNull();
    expect(exigirPuedeCerrar(clase(c.inicio, { listaCerradaAt: new Date() }), mx('2026-12-10', '19:00'))?.codigo).toBe('LISTA_CERRADA');
  });
  it('una clase cancelada no tiene lista', () => {
    expect(estadoDeLista(clase(c.inicio, { canceladaAt: new Date() }), mx('2026-12-10', '18:30'))).toBe('SIN_LISTA');
  });
  it('cerrada por corte aunque nadie guardó el cierre', () => {
    expect(estadoDeLista(c, mx('2026-12-11', '03:01'))).toBe('CERRADA');
  });
  it('el Operador solo hoy y ayer; Gerente y Dueño cualquier día', () => {
    expect(diaPermitido('OPERADOR', '2026-12-10', '2026-12-10')).toBe(true);
    expect(diaPermitido('OPERADOR', '2026-12-09', '2026-12-10')).toBe(true);
    expect(diaPermitido('OPERADOR', '2026-12-08', '2026-12-10')).toBe(false);
    expect(diaPermitido('GERENTE', '2026-01-01', '2026-12-10')).toBe(true);
    expect(diaPermitido('DUENO', '2026-01-01', '2026-12-10')).toBe(true);
  });
});

describe('marcas y conteo', () => {
  it('cerrada por corte, lo sin marca se ve como No asistió del sistema', () => {
    expect(marcaEfectiva({ asistencia: null, marcadaPor: null }, true)).toEqual({ asistencia: 'NO_ASISTIO', marcadaPor: 'SISTEMA' });
    expect(marcaEfectiva({ asistencia: null, marcadaPor: null }, false)).toEqual({ asistencia: null, marcadaPor: null });
    expect(marcaEfectiva({ asistencia: 'ASISTIO', marcadaPor: 'PERSONA' }, true).marcadaPor).toBe('PERSONA');
  });
  it('cuenta asistieron, no asistieron y sin marcar', () => {
    expect(contar([
      { asistencia: 'ASISTIO', marcadaPor: 'PERSONA' },
      { asistencia: 'NO_ASISTIO', marcadaPor: 'SISTEMA' },
      { asistencia: null, marcadaPor: null },
    ])).toEqual({ total: 3, asistieron: 1, noAsistieron: 1, sinMarcar: 1 });
  });
});
