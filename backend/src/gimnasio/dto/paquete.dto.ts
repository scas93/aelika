import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';

export const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const PRECIO_MINIMO = 10;
export const MSG_PRECIO_MINIMO =
  'El precio mínimo es $10.00. Escribe un monto de $10.00 o más.';

/** El formulario manda el paquete completo, al crear y al editar. */
export class PaqueteDto {
  @Transform(recortar)
  @IsString({ message: 'Escribe el nombre del paquete.' })
  @IsNotEmpty({ message: 'Escribe el nombre del paquete.' })
  @MaxLength(80, { message: 'El nombre no puede pasar de 80 caracteres.' })
  nombre: string;

  /** null = clases ilimitadas. */
  @IsOptional()
  @IsInt({
    message: 'El número de clases debe ser un número entero mayor que 0.',
  })
  @Min(1, {
    message: 'El número de clases debe ser un número entero mayor que 0.',
  })
  @Max(1000, { message: 'El número de clases no puede pasar de 1000.' })
  clases?: number | null;

  @IsNumber({ maxDecimalPlaces: 2 }, { message: MSG_PRECIO_MINIMO })
  @Min(PRECIO_MINIMO, { message: MSG_PRECIO_MINIMO })
  @Max(999999.99, { message: 'El precio es demasiado alto.' })
  precio: number;

  @IsBoolean()
  aceptaTarjeta: boolean;

  @IsBoolean()
  aceptaEfectivo: boolean;

  /** null = sin límite. */
  @IsOptional()
  @IsInt({
    message:
      'El límite por persona debe ser un número entero mayor que 0, o quedar vacío.',
  })
  @Min(1, {
    message:
      'El límite por persona debe ser un número entero mayor que 0, o quedar vacío.',
  })
  @Max(1000, { message: 'El límite por persona no puede pasar de 1000.' })
  limitePorPersona?: number | null;

  @IsBoolean()
  visible: boolean;

  @IsBoolean()
  masElegido: boolean;

  /** Solo se elige al crear; después no cambia. */
  @IsOptional()
  @IsBoolean()
  esPrueba?: boolean;
}

export class OrdenPaquetesDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  ids: string[];
}
