import { IsIn, IsOptional } from 'class-validator';

/** Desde dónde se conecta: decide a qué pantalla del panel regresa Stripe. No admite direcciones libres. */
export class ConectarStripeDto {
  @IsOptional()
  @IsIn(['alta', 'ajustes'])
  destino?: 'alta' | 'ajustes';
}
