import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { recortar } from './paquete.dto';
import { PERIODOS, type Periodo } from '../series';

export const ALCANCES = ['SOLO', 'SIGUIENTES'] as const;
export type Alcance = (typeof ALCANCES)[number];

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MSG_INSTRUCTOR = 'Escribe el nombre del instructor.';
const MSG_DISCIPLINA = 'Elige una disciplina.';
const MSG_CUPO = 'Escribe cuántas personas caben. Debe ser mayor que 0.';
const MSG_DURACION =
  'Escribe cuántos minutos dura la clase. Debe ser mayor que 0.';
const MSG_FECHA = 'Elige la fecha de inicio.';
const MSG_HORA = 'Elige la hora de inicio.';

class DatosClaseDto {
  @IsString({ message: MSG_DISCIPLINA })
  @IsNotEmpty({ message: MSG_DISCIPLINA })
  disciplinaId: string;

  @Transform(recortar)
  @IsString({ message: MSG_INSTRUCTOR })
  @IsNotEmpty({ message: MSG_INSTRUCTOR })
  @MaxLength(80, {
    message: 'El nombre del instructor no puede pasar de 80 caracteres.',
  })
  instructor: string;

  @IsInt({ message: MSG_CUPO })
  @Min(1, { message: MSG_CUPO })
  @Max(1000, { message: 'El cupo no puede pasar de 1000 personas.' })
  cupo: number;

  @IsInt({ message: MSG_DURACION })
  @Min(1, { message: MSG_DURACION })
  @Max(600, { message: 'La duración no puede pasar de 600 minutos.' })
  duracionMinutos: number;

  @Matches(HORA, { message: MSG_HORA })
  hora: string;
}

export class CrearClaseDto extends DatosClaseDto {
  @Matches(FECHA, { message: MSG_FECHA })
  fecha: string;

  /** Con días la clase se repite cada semana. 1 = lunes … 7 = domingo. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty({ message: 'Elige al menos un día para repetir la clase.' })
  @ArrayUnique()
  @IsIn([1, 2, 3, 4, 5, 6, 7], { each: true })
  dias?: number[];

  /** Cuánto dura la serie desde `fecha`. Sin indicarlo, 1 semana. */
  @IsOptional()
  @IsIn(PERIODOS, {
    message:
      'Elige cuánto tiempo se repite: 1 semana, 2 semanas, 1 mes o 2 meses.',
  })
  periodo?: Periodo;

  /** «Ya hay una clase a esa hora, ¿crear otra?»: la pantalla lo manda en true al confirmar. */
  @IsOptional()
  @IsBoolean()
  confirmarMismaHora?: boolean;
}

export class EditarClaseDto extends DatosClaseDto {
  @IsIn(ALCANCES)
  alcance: Alcance;

  /** Solo se puede cambiar con «solo esta». */
  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  fecha?: string;

  /** Cambiar día u hora con reservaciones pide confirmar (se vuelven «cancelación libre»). */
  @IsOptional()
  @IsBoolean()
  confirmarReservaciones?: boolean;
}

export class CancelarClaseDto {
  @IsIn(ALCANCES)
  alcance: Alcance;
}
