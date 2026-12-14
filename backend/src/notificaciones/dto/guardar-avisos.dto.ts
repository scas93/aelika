import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class GuardarAvisosDto {
  @IsBoolean()
  correo: boolean;

  // El formato se valida en el servicio, y solo si el correo está encendido.
  @IsOptional()
  @IsString()
  @MaxLength(254)
  correoDestino?: string;

  @IsBoolean()
  telegram: boolean;
}
