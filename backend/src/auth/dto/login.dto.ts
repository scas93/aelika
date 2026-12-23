import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(1)
  password: string;

  /** Credencial que dio un login anterior en este dispositivo (ver auth/dispositivo.ts). Opcional. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dispositivo?: string;
}
