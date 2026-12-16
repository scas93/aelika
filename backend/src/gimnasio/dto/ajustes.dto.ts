import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ColorMarca } from '../../../generated/prisma/enums';
import { recortar } from './paquete.dto';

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
}
