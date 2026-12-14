import { R2StorageService } from './r2-storage.service';

describe('R2StorageService.eliminar', () => {
  const env = { ...process.env };
  const send = jest.fn().mockResolvedValue({});
  let storage: R2StorageService;

  beforeEach(() => {
    send.mockClear();
    Object.assign(process.env, {
      R2_ACCOUNT_ID: 'a',
      R2_ACCESS_KEY_ID: 'b',
      R2_SECRET_ACCESS_KEY: 'c',
      R2_BUCKET: 'bucket',
      R2_PUBLIC_BASE_URL: 'https://img.test/',
    });
    storage = new R2StorageService();
    (storage as unknown as { client: unknown }).client = { send };
  });
  afterAll(() => {
    process.env = env;
  });

  it('borra solo lo que vive bajo el prefijo del negocio', async () => {
    await storage.eliminar('https://img.test/logos/t1/x.png', 'logos/t1/');
    expect(send).toHaveBeenCalledTimes(1);
    const [[comando]] = send.mock.calls as [[{ input: unknown }]];
    expect(comando.input).toEqual({
      Bucket: 'bucket',
      Key: 'logos/t1/x.png',
    });
  });

  it('no toca logos cargados a mano, de otro negocio o de otro sitio', async () => {
    for (const url of [
      'https://otro.com/logos/t1/x.png',
      'https://img.test/logos/t2/x.png',
      'https://img.test/marca.png',
      null,
    ]) {
      await storage.eliminar(url, 'logos/t1/');
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('si R2 falla no lanza', async () => {
    send.mockRejectedValueOnce(new Error('caído'));
    await expect(
      storage.eliminar('https://img.test/logos/t1/x.png', 'logos/t1/'),
    ).resolves.toBeUndefined();
  });
});
