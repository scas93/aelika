import { MENSAJES_DE_COMPRA, type DondeComprar } from './tienda.service';
import { nombreParaConfirmar } from './nombre';
import { accesoDisponible, codigoEnLogActivo } from './tienda-config';
import { elegirPaquete } from '../reservas';

describe('tienda del gimnasio: piezas puras', () => {
  it('antes de confirmar solo se enseña el nombre y la inicial del apellido', () => {
    expect(nombreParaConfirmar('Mariana López García')).toBe('Mariana L.');
    expect(nombreParaConfirmar('  beto   ruiz ')).toBe('beto R.');
    expect(nombreParaConfirmar('Ana')).toBe('Ana');
  });

  it('el código en el log solo vale en local y en el proyecto de staging, con la variable del gimnasio', () => {
    const si = { GIMNASIO_CODIGO_EN_LOG: 'true' };
    expect(codigoEnLogActivo(si)).toBe(true);
    expect(
      codigoEnLogActivo({ ...si, RAILWAY_PROJECT_NAME: 'aelika-staging' }),
    ).toBe(true);
    expect(
      codigoEnLogActivo({ ...si, RAILWAY_PROJECT_NAME: 'aelika-production' }),
    ).toBe(false);
    expect(codigoEnLogActivo({ ...si, RAILWAY_PROJECT_NAME: 'otro' })).toBe(
      false,
    );
    expect(
      codigoEnLogActivo({ ...si, RAILWAY_ENVIRONMENT: 'production' }),
    ).toBe(false);
    expect(codigoEnLogActivo({ PORTAL_CODIGO_EN_LOG: 'true' })).toBe(false);
  });

  it('sin número y plantilla propios del gimnasio no hay acceso (fuera de pruebas)', () => {
    const t = {
      botWebhookUrl: 'https://bot.test',
      gimnasioWhatsappNumero: '5512345678',
      gimnasioPlantillaNombre: 'codigo',
      gimnasioPlantillaIdioma: 'es_MX',
    };
    expect(accesoDisponible(t)).toBe(true);
    for (const falta of Object.keys(t))
      expect(accesoDisponible({ ...t, [falta]: null })).toBe(false);
  });

  it('el aviso de vigencia le habla al socio en la tienda y del socio en el panel', () => {
    const vigente = {
      id: 'c',
      estado: 'CONFIRMADA' as const,
      inicioDia: '2026-09-01',
      vigenciaDias: 30,
      clasesTotales: 8,
      clasesUsadas: 0,
      confirmadaAt: new Date('2026-09-01T12:00:00Z'),
    };
    const mensaje = (para: 'PANEL' | 'SOCIO') => {
      const r = elegirPaquete([vigente], null, '2026-10-05', (f) => f, para);
      return 'error' in r ? r.error.mensaje : '';
    };
    expect(mensaje('SOCIO')).toContain('vence tu paquete');
    // Dónde comprarlo lo agrega la tienda, según lo que acepte el gimnasio.
    expect(mensaje('SOCIO')).toContain('necesitas un paquete nuevo.');
    expect(mensaje('SOCIO')).not.toMatch(/recepción|tarjeta/);
    expect(mensaje('PANEL')).toContain('vence su paquete');
  });
});

describe('avisos que mandan a comprar', () => {
  const FUERA = 'Vence antes. Para reservarla necesitas un paquete nuevo.';
  const textos = (donde: DondeComprar) =>
    ['SIN_PAQUETE', 'SIN_SALDO', 'CLASE_FUERA_DE_VIGENCIA'].map((c) =>
      MENSAJES_DE_COMPRA[c](donde, FUERA),
    );

  it('solo efectivo: nunca sugiere tarjeta', () => {
    for (const t of textos('en recepción')) {
      expect(t).toContain('en recepción');
      expect(t).not.toMatch(/tarjeta|aquí/);
    }
  });

  it('solo tarjeta: nunca manda a recepción', () => {
    for (const t of textos('aquí con tarjeta')) {
      expect(t).toContain('aquí con tarjeta');
      expect(t).not.toMatch(/recepción|efectivo/);
    }
  });

  it('ambos ofrece las dos; sin nada a la venta no dice dónde', () => {
    for (const t of textos('aquí o en recepción'))
      expect(t).toContain('aquí o en recepción');
    for (const t of textos(null))
      expect(t).not.toMatch(/recepción|tarjeta|efectivo|Cómpralo|Compra/);
  });

  it('el aviso de vigencia con paquete en cola no cambia', () => {
    expect(
      MENSAJES_DE_COMPRA.CLASE_FUERA_DE_VIGENCIA('en recepción', 'Espera al siguiente.'),
    ).toBe('Espera al siguiente.');
  });
});
