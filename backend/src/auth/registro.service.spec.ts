import * as bcrypt from 'bcrypt';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { JwtService } from '@nestjs/jwt';
import { MemoriaCodigosStore } from '../portal/codigos-store';
import { AltaGuard } from './alta.guard';
import { AltaService } from './alta.service';
import { AuthService } from './auth.service';
import { RegistroService } from './registro.service';
import { LIMITES, LimitesService } from './limites.service';
import { AltaNegocioDto } from './dto/alta-negocio.dto';
import { CrearNegocioDto, RegisterDto } from './dto/register.dto';
import { slugPermitido } from './slugs';

/** Base de datos en memoria: solo lo que usan el alta y el login. */
function baseFalsa() {
  const tenants: any[] = [];
  const users: any[] = [];
  const cuentas: any[] = [];
  const buscar =
    (filas: any[]) =>
    async ({ where }: any) =>
      filas.find((f) =>
        where.id
          ? f.id === where.id
          : where.slug
            ? f.slug === where.slug
            : f.email === where.email,
      ) ?? null;
  const db = {
    tenants,
    users,
    cuentas,
    tenant: {
      findUnique: jest.fn(buscar(tenants)),
      create: jest.fn(async ({ data }: any) => {
        if (tenants.some((t) => t.slug === data.slug))
          throw Object.assign(new Error('dup'), { code: 'P2002' });
        const id = `t${tenants.length + 1}`;
        const user = {
          tenantId: id,
          activo: true,
          ...data.users.create,
          id: data.users.create.id ?? `u${users.length + 1}`,
        };
        const tenant = { ...data, id, users: [user] };
        tenants.push(tenant);
        users.push(user);
        return tenant;
      }),
    },
    user: { findUnique: jest.fn(buscar(users)) },
    cuentaSinNegocio: {
      findUnique: jest.fn(buscar(cuentas)),
      create: jest.fn(async ({ data }: any) => {
        if (cuentas.some((c) => c.email === data.email))
          throw Object.assign(new Error('dup'), { code: 'P2002' });
        const cuenta = {
          id: `00000000-0000-4000-8000-00000000000${cuentas.length + 1}`,
          ...data,
        };
        cuentas.push(cuenta);
        return cuenta;
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        const i = cuentas.findIndex((c) => c.id === where.id);
        if (i >= 0) cuentas.splice(i, 1);
        return { count: i >= 0 ? 1 : 0 };
      }),
    },
    // Si algo falla, regresa la cuenta que la transacción haya borrado.
    $transaction: jest.fn(async (fn: (tx: any) => unknown): Promise<any> => {
      let borrada: any;
      const tx = {
        ...db,
        cuentaSinNegocio: {
          deleteMany: async (args: any) => {
            borrada = cuentas.find((c) => c.id === args.where.id);
            return db.cuentaSinNegocio.deleteMany(args);
          },
        },
      };
      try {
        return await fn(tx);
      } catch (e) {
        if (borrada) cuentas.push(borrada);
        throw e;
      }
    }),
    // Solo se usa para buscar por lower(email).
    $queryRaw: jest.fn(async (_sql: unknown, email: string) =>
      users
        .filter((u) => u.email.toLowerCase() === email)
        .map((u) => ({ id: u.id })),
    ),
    planAelika: { findFirst: jest.fn(async () => ({ id: 'plan' })) },
  };
  return db;
}

function montar() {
  const db = baseFalsa();
  const store = new MemoriaCodigosStore();
  const correos = { enviar: jest.fn().mockResolvedValue(undefined) };
  const jwt = new JwtService({ secret: 'secreto' });
  const config = { getOrThrow: () => 'secreto' };
  const auth = new AuthService(db as never, jwt);
  const alta = new AltaService(db as never, auth, jwt, config as never);
  const limites = new LimitesService(store);
  const registro = new RegistroService(
    db as never,
    alta,
    correos as never,
    limites,
    store,
    config as never,
  );
  const ultimoCodigo = () =>
    correos.enviar.mock.calls.at(-1)![1].destacado as string;
  /** Pasos 1 y 2 completos: devuelve el id de la cuenta sin negocio. */
  const cuentaVerificada = async (email = 'ana@correo.mx') => {
    const { registroId } = await registro.registrar(dto({ email }));
    await registro.verificar(registroId, ultimoCodigo());
    return db.cuentas.find((c) => c.email === email)!.id as string;
  };
  const guardia = (token: string) => {
    const req: any = { headers: { authorization: `Bearer ${token}` } };
    new AltaGuard(jwt, config as never).canActivate({
      switchToHttp: () => ({ getRequest: () => req }),
    } as never);
    return req.cuentaAltaId as string;
  };
  return {
    db,
    store,
    correos,
    auth,
    alta,
    jwt,
    limites,
    registro,
    ultimoCodigo,
    cuentaVerificada,
    guardia,
  };
}

const dto = (over: Partial<RegisterDto> = {}) =>
  ({
    nombreDueno: 'Ana',
    email: 'ana@correo.mx',
    password: 'contrasena-1',
    ...over,
  }) as RegisterDto;
const negocio = (over: Partial<AltaNegocioDto> = {}) =>
  ({
    nombreNegocio: 'Negocio',
    slug: 'mi-negocio',
    giroNegocio: 'RETAIL',
    ...over,
  }) as AltaNegocioDto;
const invalidos = (cls: new () => object, datos: object) =>
  validateSync(plainToInstance(cls, datos)).map((e) => e.property);

const falla = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e: any) {
    return { status: e.getStatus?.(), ...(e.getResponse?.() as object) } as {
      status: number;
      code?: string;
      message: string;
      reintentarEnSegundos?: number;
    };
  }
  throw new Error('se esperaba un error');
};
const otro = (codigo: string) => (codigo === '000000' ? '111111' : '000000');

beforeEach(() =>
  jest.useFakeTimers({
    now: new Date('2026-12-12T12:00:00Z'),
    doNotFake: ['nextTick', 'setImmediate'],
  }),
);
afterEach(() => jest.useRealTimers());
const avanzar = (segundos: number) =>
  jest.setSystemTime(Date.now() + segundos * 1000);

describe('pasos 1 y 2: cuenta y verificación de correo', () => {
  it('el registro no crea nada; con el código correcto se crea la cuenta, todavía sin negocio', async () => {
    const { registro, db, ultimoCodigo, correos } = montar();
    const r = await registro.registrar(dto());
    expect(Object.keys(r).sort()).toEqual([
      'email',
      'reenviarEnSegundos',
      'registroId',
    ]);
    expect(db.cuentas).toHaveLength(0);
    expect(correos.enviar.mock.calls[0][0]).toBe('ana@correo.mx');
    expect(ultimoCodigo()).toMatch(/^\d{6}$/);

    const sesion = await registro.verificar(r.registroId, ultimoCodigo());
    expect(sesion.alta).toEqual({ paso: 3 });
    expect(db.cuentas).toHaveLength(1);
    expect(db.tenants).toHaveLength(0);
    expect(db.users).toHaveLength(0);
  });

  it('código incorrecto: no crea nada y deja seguir intentando', async () => {
    const { registro, db, ultimoCodigo } = montar();
    const { registroId } = await registro.registrar(dto());
    expect(
      (await falla(registro.verificar(registroId, otro(ultimoCodigo())))).code,
    ).toBe('CODIGO_INCORRECTO');
    expect(db.cuentas).toHaveLength(0);
    await expect(
      registro.verificar(registroId, ultimoCodigo()),
    ).resolves.toHaveProperty('accessToken');
  });

  it('código expirado a los 10 minutos', async () => {
    const { registro, ultimoCodigo } = montar();
    const { registroId } = await registro.registrar(dto());
    avanzar(10 * 60 + 1);
    expect(
      (await falla(registro.verificar(registroId, ultimoCodigo()))).code,
    ).toBe('CODIGO_VENCIDO');
  });

  it('5 intentos fallidos invalidan el código, aunque después se mande el correcto', async () => {
    const { registro, db, ultimoCodigo } = montar();
    const { registroId } = await registro.registrar(dto());
    const malo = otro(ultimoCodigo());
    for (let i = 0; i < 4; i++)
      expect((await falla(registro.verificar(registroId, malo))).code).toBe(
        'CODIGO_INCORRECTO',
      );
    expect((await falla(registro.verificar(registroId, malo))).code).toBe(
      'CODIGO_AGOTADO',
    );
    expect(
      (await falla(registro.verificar(registroId, ultimoCodigo()))).code,
    ).toBe('CODIGO_VENCIDO');
    expect(db.cuentas).toHaveLength(0);
  });

  it('el código no se puede usar dos veces', async () => {
    const { registro, db, ultimoCodigo } = montar();
    const { registroId } = await registro.registrar(dto());
    const codigo = ultimoCodigo();
    await registro.verificar(registroId, codigo);
    expect((await falla(registro.verificar(registroId, codigo))).code).toBe(
      'REGISTRO_VENCIDO',
    );
    expect(db.cuentas).toHaveLength(1);
  });

  it('pedir un código nuevo invalida el vigente', async () => {
    const { registro, ultimoCodigo } = montar();
    const { registroId } = await registro.registrar(dto());
    const primero = ultimoCodigo();
    avanzar(61);
    await registro.reenviar(registroId);
    const segundo = ultimoCodigo();
    if (primero !== segundo)
      expect((await falla(registro.verificar(registroId, primero))).code).toBe(
        'CODIGO_INCORRECTO',
      );
    await expect(
      registro.verificar(registroId, segundo),
    ).resolves.toHaveProperty('accessToken');
  });
});

describe('reenvío con límites', () => {
  it('espera mínima de 60 s con el tiempo que falta', async () => {
    const { registro, correos } = montar();
    const { registroId } = await registro.registrar(dto());
    avanzar(20);
    const e = await falla(registro.reenviar(registroId));
    expect(e).toMatchObject({
      status: 429,
      code: 'DEMASIADOS_INTENTOS',
      reintentarEnSegundos: 40,
    });
    expect(e.message).toContain('40 segundos');
    expect(correos.enviar).toHaveBeenCalledTimes(1);
    avanzar(40);
    await expect(registro.reenviar(registroId)).resolves.toBeDefined();
  });

  it('máximo 5 correos por hora y 10 por día para el mismo correo', async () => {
    const { registro, correos } = montar();
    const { registroId } = await registro.registrar(dto());
    const reenviarTrasEspera = () => {
      avanzar(61);
      return registro.reenviar(registroId);
    };
    for (let i = 0; i < 4; i++) await reenviarTrasEspera();
    expect((await falla(reenviarTrasEspera())).status).toBe(429);
    avanzar(3600);
    for (let i = 0; i < 4; i++) await reenviarTrasEspera();
    expect(correos.enviar.mock.calls.length).toBe(9);
    avanzar(3600);
    await reenviarTrasEspera();
    expect((await falla(reenviarTrasEspera())).status).toBe(429);
    expect(correos.enviar.mock.calls.length).toBe(10);
  });

  it('si Redis no responde, no se registra ni se envía nada (503)', async () => {
    const { registro, store, correos } = montar();
    store.caido = true;
    expect((await falla(registro.registrar(dto()))).status).toBe(503);
    expect(correos.enviar).not.toHaveBeenCalled();
  });
});

describe('paso 3: el negocio', () => {
  it('crea el negocio B2C en borrador, en prueba sin fecha, con su Admin, y entrega sesión de panel', async () => {
    const { alta, db, cuentaVerificada, jwt } = montar();
    const id = await cuentaVerificada();
    const sesion = (await alta.crearNegocio(id, negocio())) as {
      accessToken: string;
    };
    expect(db.tenants[0]).toMatchObject({
      slug: 'mi-negocio',
      tipoStorefront: 'RETAIL_B2C',
      estadoTienda: 'BORRADOR',
      estadoCuenta: 'EN_PRUEBA',
      planId: 'plan',
      giroNegocio: 'RETAIL',
    });
    expect(db.users[0]).toMatchObject({
      id,
      email: 'ana@correo.mx',
      nombre: 'Ana',
      rol: 'DUENO',
    });
    expect(db.cuentas).toHaveLength(0);
    expect(jwt.decode(sesion.accessToken)).toMatchObject({
      sub: id,
      tenantId: 't1',
      rol: 'DUENO',
    });
  });

  it('repetir la petición (se perdió la respuesta) devuelve la sesión sin crear otro negocio', async () => {
    const { alta, db, cuentaVerificada } = montar();
    const id = await cuentaVerificada();
    await alta.crearNegocio(id, negocio());
    await expect(alta.crearNegocio(id, negocio())).resolves.toHaveProperty(
      'user',
    );
    expect(db.tenants).toHaveLength(1);
  });

  it('carrera por una misma liga: uno gana; el otro recibe el mensaje, conserva su cuenta y elige otra', async () => {
    const { alta, db, cuentaVerificada } = montar();
    const a = await cuentaVerificada('a@correo.mx');
    const b = await cuentaVerificada('b@correo.mx');
    const resultados = await Promise.allSettled([
      alta.crearNegocio(a, negocio()),
      alta.crearNegocio(b, negocio()),
    ]);
    expect(resultados.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const error = resultados.find(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(error.reason.getResponse()).toMatchObject({
      code: 'SLUG_OCUPADO',
      message: 'Ya está en uso. Prueba con otro nombre.',
    });
    expect(db.cuentas).toHaveLength(1);
    await alta.crearNegocio(db.cuentas[0].id, negocio({ slug: 'otra-liga' }));
    expect(db.tenants.map((t) => t.slug)).toEqual(['mi-negocio', 'otra-liga']);
  });

  it('disponibilidad en vivo: libre, en uso, reservada e inválida; una reservada no se crea', async () => {
    const { auth, alta, cuentaVerificada } = montar();
    const id = await cuentaVerificada();
    expect(await auth.revisarSlug('mi-negocio')).toBeNull();
    expect(await auth.revisarSlug('admin')).toBe('RESERVADO');
    expect(await auth.revisarSlug('ab')).toBe('INVALIDO');
    expect(
      await falla(alta.crearNegocio(id, negocio({ slug: 'admin' }))),
    ).toMatchObject({ code: 'SLUG_RESERVADO' });
    await alta.crearNegocio(id, negocio());
    expect(await auth.revisarSlug('mi-negocio')).toBe('EN_USO');
  });

  it.each(['RESTAURANTE', 'MAYORISTA', 'HOTEL', 'GIMNASIO', 'SALON'])(
    'rechaza el giro %s',
    (giroNegocio) => {
      expect(
        invalidos(AltaNegocioDto, { ...negocio(), giroNegocio }),
      ).toContain('giroNegocio');
    },
  );

  it('el token del alta solo sirve para el alta y uno de panel no sirve aquí', async () => {
    const { alta, guardia, jwt, cuentaVerificada } = montar();
    const id = await cuentaVerificada();
    const { accessToken } = alta.sesion(id);
    expect(guardia(accessToken)).toBe(id);
    expect(() => jwt.verify(accessToken)).toThrow();
    expect(() => guardia(jwt.sign({ sub: id, tipo: 'ALTA' }))).toThrow();
  });
});

describe('volver a entrar y cuentas existentes', () => {
  it('sin verificar no hay cuenta, y el login con su contraseña permite retomar', async () => {
    const { registro, alta } = montar();
    const { registroId } = await registro.registrar(dto());
    expect(await alta.entrar('ana@correo.mx', 'contrasena-1')).toBeNull();
    expect(
      await registro.pendienteDeLogin('ANA@correo.mx', 'contrasena-1'),
    ).toBe(registroId);
    expect(
      await registro.pendienteDeLogin('ana@correo.mx', 'otra-contrasena'),
    ).toBeNull();
  });

  it('verificada sin negocio: el login la regresa al paso 3, no al panel', async () => {
    const { alta, auth, cuentaVerificada } = montar();
    await cuentaVerificada();
    expect(
      (
        await falla(
          auth.login({ email: 'ana@correo.mx', password: 'contrasena-1' }),
        )
      ).status,
    ).toBe(401);
    await expect(
      alta.entrar('ana@correo.mx', 'contrasena-1'),
    ).resolves.toMatchObject({ alta: { paso: 3 } });
    expect(await alta.entrar('ana@correo.mx', 'mala-contrasena')).toBeNull();
  });

  it('una cuenta existente entra igual, también si su correo se guardó con mayúsculas', async () => {
    const { db, auth } = montar();
    db.users.push({
      id: 'viejo',
      tenantId: 't0',
      email: 'Dueño@Negocio.mx',
      passwordHash: await bcrypt.hash('clave-vieja', 4),
      rol: 'DUENO',
      activo: true,
    });
    await expect(
      auth.login({ email: 'Dueño@Negocio.mx', password: 'clave-vieja' }),
    ).resolves.toHaveProperty('accessToken');
    await expect(
      auth.login({ email: 'dueño@negocio.mx', password: 'clave-vieja' }),
    ).resolves.toHaveProperty('accessToken');
  });
});

describe('sin enumeración de cuentas', () => {
  it('registro, reenvío, verificación y login pendiente responden igual con un correo ya registrado', async () => {
    const { registro, db, correos, auth } = montar();
    db.users.push({
      id: 'viejo',
      tenantId: 't0',
      email: 'ya@existe.mx',
      passwordHash: await bcrypt.hash('la-original', 4),
      rol: 'DUENO',
      activo: true,
    });
    const original = { ...db.users[0] };
    const nuevo = await registro.registrar(dto({ email: 'nuevo@correo.mx' }));
    const repetido = await registro.registrar(dto({ email: 'ya@existe.mx' }));
    expect(Object.keys(repetido)).toEqual(Object.keys(nuevo));

    // Al dueño del correo se le avisa; nunca recibe un código.
    const aviso = correos.enviar.mock.calls[1];
    expect(aviso[0]).toBe('ya@existe.mx');
    expect(aviso[1].destacado).toBeUndefined();

    for (const r of [nuevo, repetido]) {
      expect((await falla(registro.reenviar(r.registroId))).status).toBe(429);
      expect(
        (await falla(registro.verificar(r.registroId, '000001'))).code,
      ).toBe('CODIGO_INCORRECTO');
    }
    expect(
      await registro.pendienteDeLogin('ya@existe.mx', 'contrasena-1'),
    ).toBe(repetido.registroId);

    // No se crea ni se pisa nada; la cuenta original sigue con su contraseña.
    expect(db.cuentas).toHaveLength(0);
    expect(db.users).toEqual([original]);
    await expect(
      auth.login({ email: 'ya@existe.mx', password: 'la-original' }),
    ).resolves.toHaveProperty('accessToken');
  });
});

describe('datos de entrada, slugs reservados y correos desechables', () => {
  it.each(['RETAIL_B2B', 'HOTEL'])(
    'el alta pública no admite %s: no se pide el tipo; el operador sí puede',
    (tipoStorefront) => {
      expect(plainToInstance(RegisterDto, dto())).not.toHaveProperty(
        'tipoStorefront',
      );
      expect(plainToInstance(AltaNegocioDto, negocio())).not.toHaveProperty(
        'tipoStorefront',
      );
      expect(
        invalidos(CrearNegocioDto, {
          ...dto(),
          ...negocio(),
          giroNegocio: 'MAYORISTA',
          tipoStorefront,
        }),
      ).toEqual([]);
    },
  );

  it('el correo llega en minúsculas y sin espacios', () => {
    expect(
      plainToInstance(RegisterDto, { email: '  Ana@Correo.MX ' }).email,
    ).toBe('ana@correo.mx');
  });

  it.each([
    'admin',
    'api',
    'tienda',
    'mayoreo',
    'lealtad',
    'portal',
    'login',
    'dashboard',
    'registrar-negocio',
    'platform',
    'internal',
    'public',
    'www',
    'aelika',
  ])('slug reservado «%s»: no disponible', async (slug) => {
    expect(await montar().auth.revisarSlug(slug)).toBe('RESERVADO');
  });

  it('la disponibilidad y el alta comparten la regla de longitud (3 a 60)', () => {
    expect(slugPermitido('ab')).toBe(false);
    expect(slugPermitido('a'.repeat(60))).toBe(true);
    expect(slugPermitido('a'.repeat(61))).toBe(false);
    expect(
      invalidos(AltaNegocioDto, negocio({ slug: 'a'.repeat(61) })),
    ).toContain('slug');
  });

  it.each(['x@mailinator.com', 'x@sub.yopmail.com'])(
    'rechaza el correo desechable %s con mensaje claro',
    async (email) => {
      const { registro, correos } = montar();
      expect(await falla(registro.registrar(dto({ email })))).toMatchObject({
        status: 400,
        code: 'CORREO_DESECHABLE',
      });
      expect(correos.enviar).not.toHaveBeenCalled();
    },
  );
});

describe('límites de cuenta (por correo y dispositivo, nunca por IP)', () => {
  it('rebasar el límite da 429 con el tiempo de espera, no afecta a otra cuenta y se libera al pasar la ventana', async () => {
    const { limites } = montar();
    for (let i = 0; i < LIMITES.loginCorreo.max; i++)
      await limites.consumir(LIMITES.loginCorreo, 'ana@x.mx');
    const e = await falla(limites.consumir(LIMITES.loginCorreo, 'ana@x.mx'));
    expect(e).toMatchObject({ status: 429, code: 'DEMASIADOS_INTENTOS' });
    expect(e.message).toMatch(/minutos/);
    await expect(
      limites.consumir(LIMITES.loginCorreo, 'beto@x.mx'),
    ).resolves.toEqual(expect.any(String));
    avanzar(900);
    await expect(
      limites.consumir(LIMITES.loginCorreo, 'ana@x.mx'),
    ).resolves.toEqual(expect.any(String));
  });

  it('un intento bueno se devuelve y no se acumula', async () => {
    const { limites } = montar();
    for (let i = 0; i < LIMITES.loginCorreo.max * 3; i++)
      await limites.devolver(
        await limites.consumir(LIMITES.loginCorreo, 'ana@x.mx'),
      );
    await expect(
      limites.consumir(LIMITES.loginCorreo, 'ana@x.mx'),
    ).resolves.toEqual(expect.any(String));
  });

  it('con Redis caído: el login deja pasar, los envíos de correo no', async () => {
    const { limites, store } = montar();
    store.caido = true;
    await expect(
      limites.consumir(LIMITES.loginCorreo, 'a', { abierto: true }),
    ).resolves.toBeNull();
    expect((await falla(limites.consumirEnvio('a@x.mx'))).status).toBe(503);
  });
});
