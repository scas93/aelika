import { CanActivate, ForbiddenException, Injectable } from '@nestjs/common';

export const CODIGO_REGISTRO_CERRADO = 'REGISTRO_CERRADO';
export const MSG_REGISTRO_CERRADO =
  'El registro de negocios todavía no está abierto. Escríbenos y damos de alta el tuyo.';

/**
 * El alta autoservicio está CERRADA salvo que el servidor la abra a propósito con `REGISTRO_ABIERTO=true`. Cualquier otro
 * valor (o ninguno) la deja cerrada. Es aparte de `NEXT_PUBLIC_REGISTRO_ABIERTO`, que en el frontend solo enseña la liga.
 */
export const registroAbierto = (env: NodeJS.ProcessEnv = process.env) =>
  env.REGISTRO_ABIERTO === 'true';

/** Va antes que la validación del cuerpo y que cualquier otro guard de la ruta: cerrado, no se lee ni se crea nada. */
@Injectable()
export class RegistroAbiertoGuard implements CanActivate {
  canActivate() {
    if (registroAbierto()) return true;
    throw new ForbiddenException({
      statusCode: 403,
      message: MSG_REGISTRO_CERRADO,
      code: CODIGO_REGISTRO_CERRADO,
    });
  }
}
