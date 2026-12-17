-- Gimnasio, etapa 3a (Reservas). Solo tablas y columnas nuevas del gimnasio; no toca Order, Payment ni enums compartidos.

-- CreateEnum
CREATE TYPE "EstadoReservacion" AS ENUM ('ACTIVA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "ResultadoReservacion" AS ENUM ('DEVUELTA', 'PERDIDA', 'CLASE_CANCELADA', 'COMPRA_ANULADA');

-- CreateEnum
CREATE TYPE "TipoMovimientoClases" AS ENUM ('DESCUENTO', 'DEVOLUCION', 'EXTENSION');

-- AlterTable
ALTER TABLE "compras_paquete" ADD COLUMN     "extendidaHasta" DATE;

-- CreateTable
CREATE TABLE "reservaciones" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "claseId" TEXT NOT NULL,
    "socioId" TEXT NOT NULL,
    "compraId" TEXT NOT NULL,
    "llave" TEXT NOT NULL,
    "estado" "EstadoReservacion" NOT NULL DEFAULT 'ACTIVA',
    "cancelacionLibre" BOOLEAN NOT NULL DEFAULT false,
    "creadaPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canceladaAt" TIMESTAMP(3),
    "canceladaPorId" TEXT,
    "resultado" "ResultadoReservacion",
    "motivo" TEXT,

    CONSTRAINT "reservaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_clases" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "socioId" TEXT NOT NULL,
    "compraId" TEXT NOT NULL,
    "reservacionId" TEXT,
    "claseId" TEXT,
    "tipo" "TipoMovimientoClases" NOT NULL,
    "cantidad" INTEGER NOT NULL DEFAULT 1,
    "extendidaHasta" DATE,
    "motivo" TEXT,
    "porId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_clases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservaciones_tenantId_socioId_estado_idx" ON "reservaciones"("tenantId", "socioId", "estado");

-- CreateIndex
CREATE INDEX "reservaciones_tenantId_compraId_estado_idx" ON "reservaciones"("tenantId", "compraId", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "reservaciones_claseId_socioId_key" ON "reservaciones"("claseId", "socioId");

-- CreateIndex
CREATE UNIQUE INDEX "reservaciones_tenantId_llave_key" ON "reservaciones"("tenantId", "llave");

-- CreateIndex
CREATE INDEX "movimientos_clases_tenantId_socioId_createdAt_idx" ON "movimientos_clases"("tenantId", "socioId", "createdAt");

-- CreateIndex
CREATE INDEX "movimientos_clases_tenantId_compraId_idx" ON "movimientos_clases"("tenantId", "compraId");

-- AddForeignKey
ALTER TABLE "reservaciones" ADD CONSTRAINT "reservaciones_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservaciones" ADD CONSTRAINT "reservaciones_claseId_fkey" FOREIGN KEY ("claseId") REFERENCES "clases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservaciones" ADD CONSTRAINT "reservaciones_socioId_fkey" FOREIGN KEY ("socioId") REFERENCES "socios_gimnasio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservaciones" ADD CONSTRAINT "reservaciones_compraId_fkey" FOREIGN KEY ("compraId") REFERENCES "compras_paquete"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_clases" ADD CONSTRAINT "movimientos_clases_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_clases" ADD CONSTRAINT "movimientos_clases_socioId_fkey" FOREIGN KEY ("socioId") REFERENCES "socios_gimnasio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_clases" ADD CONSTRAINT "movimientos_clases_compraId_fkey" FOREIGN KEY ("compraId") REFERENCES "compras_paquete"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_clases" ADD CONSTRAINT "movimientos_clases_reservacionId_fkey" FOREIGN KEY ("reservacionId") REFERENCES "reservaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_clases" ADD CONSTRAINT "movimientos_clases_claseId_fkey" FOREIGN KEY ("claseId") REFERENCES "clases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Red de seguridad: ni un lugar de más ni un contador negativo, aunque dos reservaciones lleguen a la vez.
ALTER TABLE "clases" ADD CONSTRAINT "clases_ocupados_rango" CHECK ("ocupados" >= 0 AND "ocupados" <= "cupo");
