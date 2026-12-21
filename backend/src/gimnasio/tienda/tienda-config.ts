// Parámetros del acceso del socio a la tienda del gimnasio (etapa 4a). Separados a propósito de los de mayoreo (portal/):
// claves de Redis, cookies, variable de pruebas y topes propios.

/** Proyecto de Railway de staging: el único desplegado donde se permite escribir el código en el log. */
export const PROYECTO_STAGING = 'aelika-staging';

export const LIMITES_SOCIO = {
  codigosPorTelefonoHora: 5,
  codigosPorTelefonoDia: 10,
  codigosPorNegocioDia: 100,
  /**
   * Por gimnasio y por el salto que conectó con la API. Detrás de la tienda esa IP puede ser compartida entre socios, por eso no
   * es más bajo; va por debajo del tope del negocio para que una sola IP no lo agote.
   */
  codigosPorIpDia: 60,
  intentosPorCodigo: 5,
  vigenciaCodigoSegundos: 30 * 60,
  /** Al reenviar se repite el código vigente solo si aún le queda al menos esto. */
  minimoParaReenviarSegundos: 10 * 60,
  esperaEntreCodigosSegundos: 60,
  /** Tiempo para confirmar «¿Eres…?» o completar el registro después de verificar el código. */
  vigenciaPasoSegundos: 15 * 60,
} as const;

export const SESION_SOCIO_DIAS = 90;
export const SESION_SOCIO_MS = SESION_SOCIO_DIAS * 24 * 60 * 60 * 1000;

/** Versión del aviso de privacidad que acepta quien se registra. Cambiarla junto con el texto de la tienda. */
export const VERSION_AVISO = 'borrador-1';

/** Local = sin ninguna variable de Railway. Cualquier otro proyecto desplegado (producción incluida) queda fuera. */
export function entornoDePruebas(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const enRailway = !!(
    env.RAILWAY_PROJECT_NAME ||
    env.RAILWAY_PROJECT_ID ||
    env.RAILWAY_ENVIRONMENT
  );
  return !enRailway || env.RAILWAY_PROJECT_NAME === PROYECTO_STAGING;
}

/**
 * Código visible en el log del servidor, solo para probar sin plantilla de Meta. Lista permitida: local y el proyecto de
 * staging. Variable propia (la de mayoreo no la activa) y el código nunca sale en una respuesta HTTP.
 */
export function codigoEnLogActivo(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.GIMNASIO_CODIGO_EN_LOG === 'true' && entornoDePruebas(env);
}

export interface EnvioDelGimnasio {
  botWebhookUrl: string | null;
  gimnasioWhatsappNumero: string | null;
  gimnasioPlantillaNombre: string | null;
  gimnasioPlantillaIdioma: string | null;
}

/** ¿El gimnasio tiene con qué mandar el código por WhatsApp desde su propio número? */
export const puedeEnviarWhatsapp = (t: EnvioDelGimnasio) =>
  Boolean(
    t.botWebhookUrl &&
    t.gimnasioWhatsappNumero &&
    t.gimnasioPlantillaNombre &&
    t.gimnasioPlantillaIdioma,
  );

/** Sin forma de entregar el código, la tienda no ofrece «Entrar» ni genera códigos. */
export const accesoDisponible = (t: EnvioDelGimnasio) =>
  puedeEnviarWhatsapp(t) || codigoEnLogActivo();
