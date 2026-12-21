import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { recortar } from './paquete.dto';

const MSG_NOMBRE = 'Escribe el nombre del socio.';
const MSG_TELEFONO_VACIO = 'Escribe el teléfono del socio.';
const MSG_MOTIVO = 'Escribe el motivo.';

export class DatosSocioDto {
  @Transform(recortar)
  @IsString({ message: MSG_NOMBRE })
  @IsNotEmpty({ message: MSG_NOMBRE })
  @MaxLength(120, { message: 'El nombre no puede pasar de 120 caracteres.' })
  nombre: string;

  /** El formato lo valida `telefonoGimnasio` (mensaje propio). */
  @IsString({ message: MSG_TELEFONO_VACIO })
  @IsNotEmpty({ message: MSG_TELEFONO_VACIO })
  @MaxLength(40, { message: 'El teléfono es demasiado largo.' })
  telefono: string;
}

/** Un socio existente (`socioId`) o uno nuevo (`socio`): uno solo de los dos. */
export class RegistrarCompraDto {
  @IsString({ message: 'Elige un paquete.' })
  @IsNotEmpty({ message: 'Elige un paquete.' })
  paqueteId: string;

  /** La genera el formulario al abrirse: reenviarla no crea otra compra. */
  @IsString({ message: 'Falta la llave del intento.' })
  @MinLength(8, { message: 'Falta la llave del intento.' })
  @MaxLength(100, { message: 'La llave del intento es demasiado larga.' })
  llave: string;

  @IsOptional()
  @IsString()
  socioId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => DatosSocioDto)
  socio?: DatosSocioDto;

  /** La solicitud pendiente del socio que quien registra ya vio en pantalla. */
  @IsOptional()
  @IsString()
  solicitudId?: string;
}

export class DescartarSolicitudDto {
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MaxLength(200, { message: 'El motivo no puede pasar de 200 caracteres.' })
  motivo?: string;
}

/** Deshacer y anular piden un motivo en texto libre. */
export class MotivoDto {
  @Transform(recortar)
  @IsString({ message: MSG_MOTIVO })
  @IsNotEmpty({ message: MSG_MOTIVO })
  @MaxLength(500, { message: 'El motivo no puede pasar de 500 caracteres.' })
  motivo: string;
}
