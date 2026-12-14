-- Estado de la tienda pública (borrador / publicada). Todos los negocios existentes quedan PUBLICADA (default de la columna):
-- ninguno queda inaccesible. Solo el registro del alta autoservicio crea negocios de menudeo en BORRADOR. publicadaAt queda
-- en NULL para los existentes (fecha desconocida, no se inventa).
CREATE TYPE "EstadoTienda" AS ENUM ('BORRADOR', 'PUBLICADA');

ALTER TABLE "tenants"
  ADD COLUMN "estadoTienda" "EstadoTienda" NOT NULL DEFAULT 'PUBLICADA',
  ADD COLUMN "publicadaAt" TIMESTAMP(3);
