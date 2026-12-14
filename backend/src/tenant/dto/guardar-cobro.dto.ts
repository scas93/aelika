import { IsBoolean } from 'class-validator';

export class GuardarCobroDto {
  @IsBoolean()
  aceptaEfectivo: boolean;

  @IsBoolean()
  aceptaTarjeta: boolean;
}
