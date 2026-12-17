import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { recortar } from './paquete.dto';

export class ReservarDto {
  @IsString({ message: 'Elige al socio.' })
  @IsNotEmpty({ message: 'Elige al socio.' })
  socioId: string;

  @IsString({ message: 'Elige la clase.' })
  @IsNotEmpty({ message: 'Elige la clase.' })
  claseId: string;

  /** La genera la pantalla al abrir el intento: reenviarla (doble toque) no crea otra reservación. */
  @IsString({ message: 'Falta la llave del intento.' })
  @MinLength(8, { message: 'Falta la llave del intento.' })
  @MaxLength(100, { message: 'La llave del intento es demasiado larga.' })
  llave: string;
}

export class CancelarReservacionDto {
  /** Solo Gerente y Dueño: devolver la clase aunque la cancelación sea tardía (con motivo). */
  @IsOptional()
  @IsBoolean()
  devolver?: boolean;

  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MaxLength(500, { message: 'El motivo no puede pasar de 500 caracteres.' })
  motivo?: string;
}
