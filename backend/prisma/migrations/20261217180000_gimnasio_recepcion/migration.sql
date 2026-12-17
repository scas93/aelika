-- Gimnasio, etapa 2 (Recepción). Solo agrega: dos enums propios y tres tablas nuevas. No toca ninguna tabla ni enum existente.
-- CreateEnum
CREATE TYPE "EstadoCompraPaquete" AS ENUM ('CONFIRMADA', 'DESHECHA', 'ANULADA');

-- CreateEnum
CREATE TYPE "OrigenCompraPaquete" AS ENUM ('RECEPCION', 'EN_LINEA');

-- CreateTable
CREATE TABLE "socios_gimnasio" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "telefono" TEXT NOT NULL,
    "creadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "socios_gimnasio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "socios_correcciones" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "socioId" TEXT NOT NULL,
    "nombreAnterior" TEXT NOT NULL,
    "telefonoAnterior" TEXT NOT NULL,
    "nombreNuevo" TEXT NOT NULL,
    "telefonoNuevo" TEXT NOT NULL,
    "porId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "socios_correcciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_paquete" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "socioId" TEXT NOT NULL,
    "paqueteId" TEXT NOT NULL,
    "llave" TEXT NOT NULL,
    "origen" "OrigenCompraPaquete" NOT NULL DEFAULT 'RECEPCION',
    "nombrePaquete" TEXT NOT NULL,
    "precio" DECIMAL(10,2) NOT NULL,
    "clasesTotales" INTEGER,
    "vigenciaDias" INTEGER NOT NULL,
    "clasesUsadas" INTEGER NOT NULL DEFAULT 0,
    "estado" "EstadoCompraPaquete" NOT NULL DEFAULT 'CONFIRMADA',
    "inicioDia" DATE,
    "confirmadaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmadaPorId" TEXT NOT NULL,
    "cerradaAt" TIMESTAMP(3),
    "cerradaPorId" TEXT,
    "motivo" TEXT,

    CONSTRAINT "compras_paquete_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "socios_gimnasio_tenantId_nombre_idx" ON "socios_gimnasio"("tenantId", "nombre");

-- CreateIndex
CREATE UNIQUE INDEX "socios_gimnasio_tenantId_telefono_key" ON "socios_gimnasio"("tenantId", "telefono");

-- CreateIndex
CREATE INDEX "socios_correcciones_tenantId_socioId_idx" ON "socios_correcciones"("tenantId", "socioId");

-- CreateIndex
CREATE INDEX "compras_paquete_tenantId_socioId_confirmadaAt_idx" ON "compras_paquete"("tenantId", "socioId", "confirmadaAt");

-- CreateIndex
CREATE INDEX "compras_paquete_tenantId_paqueteId_socioId_idx" ON "compras_paquete"("tenantId", "paqueteId", "socioId");

-- CreateIndex
CREATE UNIQUE INDEX "compras_paquete_tenantId_llave_key" ON "compras_paquete"("tenantId", "llave");

-- AddForeignKey
ALTER TABLE "socios_gimnasio" ADD CONSTRAINT "socios_gimnasio_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "socios_correcciones" ADD CONSTRAINT "socios_correcciones_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "socios_correcciones" ADD CONSTRAINT "socios_correcciones_socioId_fkey" FOREIGN KEY ("socioId") REFERENCES "socios_gimnasio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compras_paquete" ADD CONSTRAINT "compras_paquete_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compras_paquete" ADD CONSTRAINT "compras_paquete_socioId_fkey" FOREIGN KEY ("socioId") REFERENCES "socios_gimnasio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

