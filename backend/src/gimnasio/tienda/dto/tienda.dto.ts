import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { recortar } from '../../dto/paquete.dto';
import { MSG_DATOS } from '../acceso-errores';

export class PedirCodigoSocioDto {
  @IsString({ message: MSG_DATOS.telefonoFalta })
  @MaxLength(30, { message: MSG_DATOS.telefonoLargo })
  telefono: string;
}

export class VerificarCodigoSocioDto extends PedirCodigoSocioDto {
  @IsString({ message: MSG_DATOS.codigo })
  @MaxLength(6, { message: MSG_DATOS.codigo })
  codigo: string;
}

export class ConfirmarSocioDto {
  @IsBoolean()
  soyYo: boolean;

  /** Solo cuando todavía no ha aceptado el aviso de privacidad. */
  @IsOptional()
  @IsBoolean()
  acepta?: boolean;
}

export class RegistrarSocioDto {
  @Transform(recortar)
  @IsString({ message: MSG_DATOS.nombreFalta })
  @MinLength(2, { message: MSG_DATOS.nombreFalta })
  @MaxLength(100, { message: MSG_DATOS.nombreLargo })
  nombre: string;

  @IsOptional()
  @Transform(recortar)
  @ValidateIf((o: RegistrarSocioDto) => !!o.correo)
  @IsEmail({}, { message: MSG_DATOS.correoMal })
  @MaxLength(200, { message: MSG_DATOS.correoLargo })
  correo?: string;

  @IsBoolean({ message: MSG_DATOS.acepta })
  acepta: boolean;
}

export class ReservarSocioDto {
  @IsString({ message: 'Elige la clase.' })
  @IsNotEmpty({ message: 'Elige la clase.' })
  claseId: string;

  @IsString({ message: 'Falta la llave del intento.' })
  @MinLength(8, { message: 'Falta la llave del intento.' })
  @MaxLength(100, { message: 'La llave del intento es demasiado larga.' })
  llave: string;
}

export class PedirPaqueteDto {
  @IsString({ message: 'Elige el paquete.' })
  @IsNotEmpty({ message: 'Elige el paquete.' })
  paqueteId: string;

  /** El precio que la pantalla mostró: solo se compara, nunca se cobra lo que mande el cliente. */
  @IsString({ message: 'Falta el precio.' })
  @MaxLength(20)
  precio: string;

  @IsString({ message: 'Falta la llave del intento.' })
  @MinLength(8, { message: 'Falta la llave del intento.' })
  @MaxLength(100, { message: 'La llave del intento es demasiado larga.' })
  llave: string;

  /** «Cambiar paquete»: la solicitud pendiente que esta reemplaza. */
  @IsOptional()
  @IsString()
  reemplaza?: string;
}

/** Pagar un paquete con tarjeta: igual que pedirlo, el precio solo se compara con el del servidor. */
export class IniciarPagoDto {
  @IsString({ message: 'Elige el paquete.' })
  @IsNotEmpty({ message: 'Elige el paquete.' })
  paqueteId: string;

  @IsString({ message: 'Falta el precio.' })
  @MaxLength(20)
  precio: string;

  @IsString({ message: 'Falta la llave del intento.' })
  @MinLength(8, { message: 'Falta la llave del intento.' })
  @MaxLength(100, { message: 'La llave del intento es demasiado larga.' })
  llave: string;
}
