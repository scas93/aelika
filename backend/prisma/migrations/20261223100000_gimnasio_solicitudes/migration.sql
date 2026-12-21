-- CreateEnum
CREATE TYPE "EstadoSolicitudPaquete" AS ENUM ('PENDIENTE', 'CONFIRMADA', 'DESCARTADA', 'CANCELADA');

-- CreateTable
CREATE TABLE "solicitudes_paquete" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "socioId" TEXT NOT NULL,
    "paqueteId" TEXT NOT NULL,
    "llave" TEXT NOT NULL,
    "nombrePaquete" TEXT NOT NULL,
    "precio" DECIMAL(10,2) NOT NULL,
    "clases" INTEGER,
    "vigenciaDias" INTEGER NOT NULL,
    "estado" "EstadoSolicitudPaquete" NOT NULL DEFAULT 'PENDIENTE',
    "pendienteDe" TEXT,
    "diaSolicitud" DATE NOT NULL,
    "ultimoDia" DATE NOT NULL,
    "creadaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltaAt" TIMESTAMP(3),
    "resueltaPorId" TEXT,
    "resueltaPorOrigen" "OrigenAutor",
    "motivo" TEXT,
    "compraId" TEXT,

    CONSTRAINT "solicitudes_paquete_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "solicitudes_paquete_pendienteDe_key" ON "solicitudes_paquete"("pendienteDe");

-- CreateIndex
CREATE UNIQUE INDEX "solicitudes_paquete_compraId_key" ON "solicitudes_paquete"("compraId");

-- CreateIndex
CREATE INDEX "solicitudes_paquete_tenantId_estado_ultimoDia_idx" ON "solicitudes_paquete"("tenantId", "estado", "ultimoDia");

-- CreateIndex
CREATE INDEX "solicitudes_paquete_tenantId_socioId_creadaAt_idx" ON "solicitudes_paquete"("tenantId", "socioId", "creadaAt");

-- CreateIndex
CREATE UNIQUE INDEX "solicitudes_paquete_tenantId_llave_key" ON "solicitudes_paquete"("tenantId", "llave");

-- AddForeignKey
ALTER TABLE "solicitudes_paquete" ADD CONSTRAINT "solicitudes_paquete_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes_paquete" ADD CONSTRAINT "solicitudes_paquete_socioId_fkey" FOREIGN KEY ("socioId") REFERENCES "socios_gimnasio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes_paquete" ADD CONSTRAINT "solicitudes_paquete_compraId_fkey" FOREIGN KEY ("compraId") REFERENCES "compras_paquete"("id") ON DELETE SET NULL ON UPDATE CASCADE;

