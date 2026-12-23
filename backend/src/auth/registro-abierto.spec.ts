import { RegistroAbiertoGuard, registroAbierto } from './registro-abierto';

describe('interruptor del registro', () => {
  it('cerrado salvo que la variable sea exactamente "true"', () => {
    expect(registroAbierto({ REGISTRO_ABIERTO: 'true' })).toBe(true);
    for (const v of [undefined, '', 'false', 'TRUE', '1', 'si', ' true'])
      expect(registroAbierto({ REGISTRO_ABIERTO: v })).toBe(false);
  });

  it('cerrado, el guard responde 403 con un código estable', () => {
    const antes = process.env.REGISTRO_ABIERTO;
    delete process.env.REGISTRO_ABIERTO;
    try {
      new RegistroAbiertoGuard().canActivate();
      throw new Error('debió rechazar');
    } catch (e) {
      expect((e as { getStatus(): number }).getStatus()).toBe(403);
      expect((e as { getResponse(): unknown }).getResponse()).toMatchObject({
        code: 'REGISTRO_CERRADO',
      });
    } finally {
      process.env.REGISTRO_ABIERTO = antes;
    }
  });
});
