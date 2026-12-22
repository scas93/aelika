import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { ESTADOS_PAGO_PANEL, type EstadoPagoPanel } from '../pagos-panel';

const FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class FiltrosDePagosDto {
  @IsIn(['EN_LINEA', 'RECEPCION'])
  canal: 'EN_LINEA' | 'RECEPCION';

  @IsOptional()
  @Matches(FECHA, { message: 'Fecha inicial no válida.' })
  desde?: string;

  @IsOptional()
  @Matches(FECHA, { message: 'Fecha final no válida.' })
  hasta?: string;

  @IsOptional()
  @IsIn(ESTADOS_PAGO_PANEL)
  estado?: EstadoPagoPanel;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;
}

export class ReembolsarDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Escribe el motivo.' })
  @IsNotEmpty({ message: 'Escribe el motivo.' })
  @MaxLength(300, { message: 'El motivo no puede pasar de 300 caracteres.' })
  motivo: string;

  /** La pantalla lo manda tras la confirmación explícita. */
  @Equals(true, { message: 'Confirma el reembolso.' })
  confirmar: boolean;
}
