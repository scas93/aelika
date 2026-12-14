import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { ColorMarca } from '../../../generated/prisma/enums';

export class ActualizarMarcaDto {
  @IsEnum(ColorMarca, { message: 'Elige Azul, Violeta, Rosa o Tinta' })
  colorMarca: ColorMarca;

  /** El paso 4 del alta lo manda al continuar: deja el paso como hecho. */
  @IsOptional()
  @IsBoolean()
  terminarPasoAlta?: boolean;
}
