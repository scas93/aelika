import { IsString, IsUUID, Matches } from 'class-validator';

export class ReenviarCodigoDto {
  @IsUUID()
  registroId: string;
}

export class VerificarCorreoDto extends ReenviarCodigoDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'El código son 6 dígitos' })
  codigo: string;
}
