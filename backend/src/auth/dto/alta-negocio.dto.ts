import { IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { GiroNegocio } from '../../../generated/prisma/enums';
import { SLUG_MAX, SLUG_MIN, SLUG_PATTERN } from '../slugs';

/** Giros que se pueden elegir en el alta autoservicio. Gimnasios, salones y mayoreo llegan después. */
export const GIROS_ALTA: GiroNegocio[] = [GiroNegocio.RETAIL];

/** Paso 3 del alta. El tipo de negocio no se pide: el alta autoservicio siempre crea menudeo B2C. */
export class AltaNegocioDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nombreNegocio: string;

  @IsString()
  @Matches(SLUG_PATTERN, {
    message: 'La liga solo puede llevar minúsculas, números y guiones',
  })
  @MinLength(SLUG_MIN)
  @MaxLength(SLUG_MAX)
  slug: string;

  @IsIn(GIROS_ALTA, { message: 'Ese giro todavía no está disponible' })
  giroNegocio: GiroNegocio;
}
