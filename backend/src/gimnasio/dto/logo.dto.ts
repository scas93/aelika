import { IsIn, IsOptional } from 'class-validator';

export const FONDOS_LOGO = ['NINGUNO', 'CLARO', 'OSCURO'] as const;

/** Campo que acompaña al archivo del logo (multipart). Sin mandarlo, el fondo no cambia. */
export class LogoGimnasioDto {
  @IsOptional()
  @IsIn(FONDOS_LOGO, { message: 'Elige sin fondo, claro u oscuro.' })
  fondo?: (typeof FONDOS_LOGO)[number];
}
