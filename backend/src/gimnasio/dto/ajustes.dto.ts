import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { HorarioSemanaDto } from '../../common/dto/horario-semana.dto';
import { ColorMarca } from '../../../generated/prisma/enums';
import { recortar } from './paquete.dto';
import { MSG_TELEFONO } from '../telefono';

export const HORAS_CANCELACION = [1, 2, 4, 6, 12, 24, 48];

export class AjustesGimnasioDto {
  @Transform(recortar)
  @IsString({ message: 'Escribe el nombre del gimnasio.' })
  @IsNotEmpty({ message: 'Escribe el nombre del gimnasio.' })
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres.' })
  @MaxLength(120, { message: 'El nombre no puede pasar de 120 caracteres.' })
  nombre: string;

  @IsOptional()
  @IsEnum(ColorMarca)
  colorMarca?: ColorMarca;

  @IsIn(HORAS_CANCELACION, {
    message:
      'Elige las horas de anticipación para cancelar: 1, 2, 4, 6, 12, 24 o 48.',
  })
  horasCancelacion: number;

  // Datos de recepción que ve el socio en la tienda. Sin mandarlos no cambian; vacío (o null) los borra.
  @IsOptional()
  @Transform(recortar)
  @IsString({ message: 'Escribe la dirección como texto.' })
  @MaxLength(500, { message: 'La dirección no puede pasar de 500 caracteres.' })
  direccion?: string | null;

  /** Libre al escribir; se valida y se guarda con sus 10 dígitos (`telefonoGimnasio`). */
  @IsOptional()
  @Transform(recortar)
  @IsString({ message: MSG_TELEFONO })
  telefono?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => HorarioSemanaDto)
  horario?: HorarioSemanaDto;
}
