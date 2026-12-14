import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

/**
 * Thin wrapper around a single Stripe client for the platform (Aelika)
 * account. No apiVersion pinned explicitly — the installed SDK's own bundled
 * default is used, so it always matches whatever this stripe-node version
 * was built against instead of a hardcoded string that could drift.
 */
@Injectable()
export class StripeService {
  readonly client: Stripe;
  /** false = no hay una llave utilizable (típico en local). Conectar Stripe responde con un aviso en vez de fallar. */
  readonly configurado: boolean;

  constructor(private readonly configService: ConfigService) {
    // En producción la llave sigue siendo obligatoria para arrancar.
    const secretKey =
      process.env.NODE_ENV === 'production'
        ? this.configService.getOrThrow<string>('STRIPE_SECRET_KEY')
        : (this.configService.get<string>('STRIPE_SECRET_KEY') ?? '');
    this.configurado = /^(sk|rk)_(test|live)_[A-Za-z0-9_]{8,}$/.test(secretKey);
    this.client = new Stripe(secretKey || 'sk_sin_configurar');
  }
}
