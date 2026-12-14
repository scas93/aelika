-- Interruptor por negocio del pago con tarjeta. Encendido para todos los existentes: su tienda no cambia.
ALTER TABLE "tenants" ADD COLUMN "aceptaTarjeta" BOOLEAN NOT NULL DEFAULT true;
