import { telefonoGimnasio } from './telefono';

describe('teléfono del gimnasio', () => {
  it.each([
    ['5512345678', '5512345678'],
    ['55 1234 5678', '5512345678'],
    ['55-1234-5678', '5512345678'],
    ['(55) 1234-5678', '5512345678'],
    ['+52 55 1234 5678', '5512345678'],
    ['+525512345678', '5512345678'],
    ['52 55 1234 5678', '5512345678'],
    ['525512345678', '5512345678'],
    ['+52 (55) 1234-5678', '5512345678'],
    ['  5512345678  ', '5512345678'],
  ])('acepta %p', (entrada, esperado) => {
    expect(telefonoGimnasio(entrada)).toBe(esperado);
  });

  it.each([
    ['vacío', ''],
    ['corto (9 dígitos)', '551234567'],
    ['muy corto', '1234'],
    ['largo (11 dígitos)', '55123456789'],
    ['largo (13 dígitos, nunca los últimos 10)', '9915512345678'],
    ['el viejo +521 de 13 dígitos', '+52 1 55 1234 5678'],
    ['+521 pegado', '+5215512345678'],
    ['52 con 11 dígitos', '52551234567'],
    ['+ con otro país', '+1 555 123 4567'],
    ['+ con 10 dígitos', '+5512345678'],
    ['letras', '55 1234 56ab'],
    ['punto como separador', '55.1234.5678'],
    ['+ en medio', '55+52 12345678'],
    ['extensión', '5512345678 ext 5'],
  ])('rechaza %s', (_caso, entrada) => {
    expect(telefonoGimnasio(entrada)).toBeNull();
  });

  it('rechaza lo que no es texto', () => {
    expect(telefonoGimnasio(5512345678)).toBeNull();
    expect(telefonoGimnasio(null)).toBeNull();
    expect(telefonoGimnasio(undefined)).toBeNull();
  });
});
