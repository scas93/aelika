import { emitirDispositivo, leerDispositivo } from './dispositivo';

const S = 'secreto-de-prueba';

describe('credencial de dispositivo', () => {
  const credencial = emitirDispositivo(S, 'ana@x.mx', 'disp-1');

  it('solo vale para el correo, el secreto y el contenido con que se firmó', () => {
    expect(leerDispositivo(S, 'ana@x.mx', credencial)).toBe('disp-1');
    expect(leerDispositivo(S, 'beto@x.mx', credencial)).toBeNull();
    expect(leerDispositivo('otro', 'ana@x.mx', credencial)).toBeNull();
    expect(
      leerDispositivo(S, 'ana@x.mx', credencial.replace('disp-1', 'disp-2')),
    ).toBeNull();
    for (const mala of [undefined, '', 'x', 'v1.a.b.c', `${credencial}.x`])
      expect(leerDispositivo(S, 'ana@x.mx', mala)).toBeNull();
  });

  it('vence al año', () => {
    const despues = Date.now() + 366 * 86_400_000;
    expect(leerDispositivo(S, 'ana@x.mx', credencial, despues)).toBeNull();
  });
});
