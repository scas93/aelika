import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class ElegirPlanDto {
  /** null solo cuando no hay planes publicados (el paso se completa igual). */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  planId?: string | null;
}

export class NombreNegocioDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2, { message: 'Escribe el nombre de tu negocio.' })
  @MaxLength(120)
  nombre: string;
}
