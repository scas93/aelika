import { limpiar, mensajeSeguro } from './limpiar';

describe('limpiar', () => {
  it.each([
    ['correo', 'Falló el envío a juan.perez+x@correo.com.mx', 'juan.perez'],
    ['teléfono con espacios', 'número 55 1234 5678 inválido', '1234'],
    ['teléfono con lada', 'enviar a +525512345678', '5512345678'],
    ['tarjeta', 'tarjeta 4242 4242 4242 4242', '4242'],
    ['RFC', 'RFC GODE561231GR8 rechazado', 'GODE561231GR8'],
    ['clientSecret', 'pi_3Abc_secret_XyZ123', 'XyZ123'],
    ['token de Telegram', 'https://api.telegram.org/bot123456:AAH-abc_def/sendMessage', 'AAH-abc_def'],
    ['valor de Postgres', 'Key (telefono)=(Juan Pérez) already exists', 'Juan'],
    ['parámetros de URL', 'GET https://x.com/a?nombre=Juan falló', 'Juan'],
  ])('oculta %s', (_caso, texto, dato) => {
    expect(limpiar(texto)).not.toContain(dato);
  });

  it('conserva identificadores y montos', () => {
    const texto = 'pedido 1b4e28ba-2fa1-11d2-883f-0016d3cca427 pi_3QxAbc123456789 cm9x1234567890abc total 450.00';
    expect(limpiar(texto)).toBe(texto);
  });

  it('de un error de Prisma deja solo el nombre y el código', () => {
    const error = Object.assign(new Error('Invalid create() { clienteNombre: "Juan" }'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    expect(mensajeSeguro(error)).toBe('PrismaClientKnownRequestError P2002');
  });
});
