import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { recortar } from './paquete.dto';

export class DisciplinaDto {
  @Transform(recortar)
  @IsString({ message: 'Escribe el nombre de la disciplina.' })
  @IsNotEmpty({ message: 'Escribe el nombre de la disciplina.' })
  @MaxLength(60, { message: 'El nombre no puede pasar de 60 caracteres.' })
  nombre: string;
}
