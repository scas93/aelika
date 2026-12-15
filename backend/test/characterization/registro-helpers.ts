import request from 'supertest';
import type { Harness } from './harness';

export const LLAVE_PLATAFORMA = 'llave-de-plataforma-de-pruebas-0123456789';

/** Código del último correo de cuenta enviado a `email` (Resend está sustituido). */
export function codigoEnviado(h: Harness, email: string): string {
  const llamada = [...h.fakes.correoEnviar.mock.calls]
    .reverse()
    .find((c) => c[0] === email);
  const codigo = /\b\d{6}\b/.exec(
    (llamada?.[1] as { texto: string } | undefined)?.texto ?? '',
  )?.[0];
  if (!codigo) throw new Error(`No se envió un código a ${email}`);
  return codigo;
}

/** Pasos 1 y 2 del alta: devuelve el token del alta (cuenta verificada sin negocio). */
export async function cuentaVerificada(
  h: Harness,
  datos: { nombreDueno?: string; email: string; password?: string },
) {
  const api = () => request(h.app.getHttpServer());
  const {
    nombreDueno = 'Dueña',
    email,
    password = 'contrasena-larga-1234',
  } = datos;
  const r = await api()
    .post('/auth/register')
    .send({ nombreDueno, email, password });
  expect(r.status).toBe(201);
  const v = await api()
    .post('/auth/verificar-correo')
    .send({ registroId: r.body.registroId, codigo: codigoEnviado(h, email) });
  expect(v.status).toBe(200);
  return v.body.accessToken as string;
}

export const crearNegocio = (
  h: Harness,
  token: string,
  datos: Record<string, unknown>,
) =>
  request(h.app.getHttpServer())
    .post('/auth/alta/negocio')
    .set('Authorization', `Bearer ${token}`)
    .send(datos);

/** Alta pública completa (pasos 1 a 3). Devuelve la sesión de panel. */
export async function registrarYVerificar(
  h: Harness,
  datos: { email: string; nombreNegocio: string; slug: string } & Record<string, unknown>,
) {
  const token = await cuentaVerificada(h, datos);
  const { nombreNegocio, slug } = datos;
  const r = await crearNegocio(h, token, {
    nombreNegocio,
    slug,
    giroNegocio: 'RETAIL',
  });
  expect(r.status).toBe(201);
  return r.body as { accessToken: string };
}

/** Alta por el operador de la plataforma (cualquier tipo de negocio). */
export const altaPorOperador = (h: Harness, datos: Record<string, unknown>) =>
  request(h.app.getHttpServer())
    .post('/platform/tenants')
    .set('X-Platform-Key', LLAVE_PLATAFORMA)
    .send(datos);

/**
 * Deja un negocio del alta listo para publicar (los pasos que la prueba no recorre): alta sin pasos pendientes y, si no
 * tiene ninguno, un horario abierto. No toca un horario ya elegido.
 */
export async function listaParaPublicar(h: Harness, slug: string) {
  const t = await h.prisma.tenant.findUniqueOrThrow({ where: { slug } });
  const horario = (t.horarioAtencion ?? {}) as Record<
    string,
    { abierto?: boolean }
  >;
  await h.prisma.tenant.update({
    where: { slug },
    data: {
      pasoAlta: null,
      ...(Object.values(horario).some((d) => d?.abierto)
        ? {}
        : {
            horarioAtencion: {
              lunes: { abierto: true, apertura: '09:00', cierre: '18:00' },
            },
          }),
    },
  });
}
