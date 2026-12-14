import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { HorarioSemanaDto } from '../../common/dto/horario-semana.dto';
import { TipoStorefront, GiroNegocio } from '../../../generated/prisma/enums';
import { SLUG_MAX, SLUG_MIN, SLUG_PATTERN } from '../slugs';

/** Datos para crear un negocio de cualquier tipo: lo usa el operador de la plataforma. */
export class CrearNegocioDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nombreNegocio: string;

  @IsString()
  @Matches(SLUG_PATTERN, {
    message: 'El slug solo puede contener minúsculas, números y guiones',
  })
  @MinLength(SLUG_MIN)
  @MaxLength(SLUG_MAX)
  slug: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nombreDueno: string;

  // Obligatorio y sin default a nivel de API a propósito — quien registra el
  // negocio debe elegirlo explícitamente (ver CLAUDE.md). El @default a
  // nivel de columna en Tenant existe solo para el backfill de tenants
  // creados antes de este campo, no para cubrir este DTO.
  @IsEnum(TipoStorefront)
  tipoStorefront: TipoStorefront;

  // Igual que tipoStorefront: obligatorio y sin default, para que quien
  // registra el negocio lo elija explícitamente. Nullable a nivel de Tenant
  // solo para no romper tenants creados antes de este campo.
  @IsEnum(GiroNegocio)
  giroNegocio: GiroNegocio;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => HorarioSemanaDto)
  horarioAtencion?: HorarioSemanaDto;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  ubicacion?: string;
}

/** Paso 1 del alta pública: solo la cuenta. El negocio se pide en el paso 3 (alta-negocio.dto.ts). */
export class RegisterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nombreDueno: string;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password: string;
}
