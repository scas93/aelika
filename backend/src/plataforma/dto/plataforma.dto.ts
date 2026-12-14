import { IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { EstadoCuenta } from '../../../generated/prisma/enums';

export class ActualizarCuentaNegocioDto {
  @IsOptional()
  @IsUUID()
  planId?: string;

  @IsOptional()
  @IsEnum(EstadoCuenta)
  estadoCuenta?: EstadoCuenta;

  // ISO 8601. null (explícito) quita la fecha; omitirlo no la toca (@IsOptional deja pasar null y undefined).
  @IsOptional()
  @IsDateString()
  pruebaTerminaAt?: string | null;
}

export class CrearPlanDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nombre: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  precioMensual: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @IsOptional()
  @IsBoolean()
  porDefecto?: boolean;
}

export class ActualizarPlanDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nombre?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  precioMensual?: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @IsOptional()
  @IsBoolean()
  porDefecto?: boolean;
}

export class ActualizarConfigPlataformaDto {
  @IsOptional()
  @IsBoolean()
  pruebaActiva?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  pruebaDias?: number;
}
