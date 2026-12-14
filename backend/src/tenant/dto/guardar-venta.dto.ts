import { Type } from 'class-transformer';
import { IsDefined, IsIn, ValidateNested } from 'class-validator';
import { HorarioSemanaDto } from '../../common/dto/horario-semana.dto';

/** Opciones del paso 5 del alta. Ajustes permite además otros valores (ver UpdateTenantDto). 0 = sin anticipación. */
export const ANTICIPACIONES_ALTA = [0, 120, 240, 1440, 2880];
export const HORIZONTES_ALTA = [7, 15, 30];

export class GuardarVentaDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => HorarioSemanaDto)
  horarioAtencion: HorarioSemanaDto;

  @IsIn(ANTICIPACIONES_ALTA, {
    message: 'Elige 2 horas, 4 horas, 1 día o 2 días de anticipación',
  })
  anticipacionPickupMinutos: number;

  @IsIn(HORIZONTES_ALTA, { message: 'Elige 7, 15 o 30 días' })
  diasMaxAgendarPickup: number;
}
