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
    expect(mensaje('SOCIO')).toContain('cómpralo en recepción');
    expect(mensaje('PANEL')).toContain('vence su paquete');
  });
});
