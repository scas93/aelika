import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Qué salió mal en el acceso del socio (`tipoError` en la respuesta). La pantalla decide con esto y nunca con el texto del mensaje,
 * que se puede redactar libremente. Ningún tipo depende de que el teléfono tenga cuenta.
 */
export type TipoErrorAcceso =
  | 'CODIGO_INCORRECTO'
  | 'CODIGO_VENCIDO'
  | 'INTENTOS_AGOTADOS'
  | 'ESPERA_REENVIO'
  | 'DEMASIADAS_SOLICITUDES'
  | 'PASO_VENCIDO'
  | 'TELEFONO_INVALIDO'
  | 'CODIGO_INVALIDO'
  | 'NOMBRE_INVALIDO'
  | 'CORREO_INVALIDO'
  | 'FALTA_AVISO'
  | 'ACCESO_NO_DISPONIBLE'
  | 'SERVICIO_NO_DISPONIBLE';

const NOMBRE_HTTP = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
};

/** El mismo cuerpo que dan las excepciones de Nest, más `tipoError`. */
export const rechazoDeAcceso = (
  estado: keyof typeof NOMBRE_HTTP,
  tipoError: TipoErrorAcceso,
  message: string,
) =>
  new HttpException(
    { message, error: NOMBRE_HTTP[estado], statusCode: estado, tipoError },
    estado,
  );

/** Mensajes de validación de los datos del acceso. Van juntos con su tipo para que redactarlos no cambie nada más. */
export const MSG_DATOS = {
  telefonoFalta: 'Escribe tu teléfono.',
  telefonoLargo: 'Ese teléfono es demasiado largo.',
  codigo: 'Escribe el código de 6 dígitos.',
  nombreFalta: 'Escribe tu nombre.',
  nombreLargo: 'El nombre no puede pasar de 100 caracteres.',
  correoMal: 'Ese correo no se ve bien. Revísalo o déjalo vacío.',
  correoLargo: 'El correo es demasiado largo.',
  acepta: 'Acepta el aviso de privacidad para continuar.',
} as const;

const TIPO_DE_DATO: Record<keyof typeof MSG_DATOS, TipoErrorAcceso> = {
  telefonoFalta: 'TELEFONO_INVALIDO',
  telefonoLargo: 'TELEFONO_INVALIDO',
  codigo: 'CODIGO_INVALIDO',
  nombreFalta: 'NOMBRE_INVALIDO',
  nombreLargo: 'NOMBRE_INVALIDO',
  correoMal: 'CORREO_INVALIDO',
  correoLargo: 'CORREO_INVALIDO',
  acepta: 'FALTA_AVISO',
};

/** Los 400 del `ValidationPipe` salen antes del servicio: aquí se les agrega el tipo del primer mensaje, el que ve la persona. */
@Catch(BadRequestException)
export class TipoDeValidacionFilter implements ExceptionFilter {
  catch(e: BadRequestException, host: ArgumentsHost) {
    const cuerpo = e.getResponse() as { message?: unknown };
    const primero: unknown = Array.isArray(cuerpo.message)
      ? cuerpo.message[0]
      : cuerpo.message;
    const dato = (Object.keys(MSG_DATOS) as (keyof typeof MSG_DATOS)[]).find(
      (k) => MSG_DATOS[k] === primero,
    );
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(e.getStatus())
      .json(dato ? { ...cuerpo, tipoError: TIPO_DE_DATO[dato] } : cuerpo);
  }
}
