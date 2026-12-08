-- Interruptor por negocio del pago en efectivo del checkout de menudeo. Encendido para todos los negocios existentes.
ALTER TABLE "tenants" ADD COLUMN "aceptaEfectivo" BOOLEAN NOT NULL DEFAULT true;
