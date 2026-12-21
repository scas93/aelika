-- CreateEnum
CREATE TYPE "OrigenAutor" AS ENUM ('PANEL', 'SOCIO');

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "gimnasioPlantillaIdioma" TEXT,
ADD COLUMN     "gimnasioPlantillaNombre" TEXT,
ADD COLUMN     "gimnasioWhatsappNumero" TEXT;

-- AlterTable
ALTER TABLE "socios_gimnasio" ADD COLUMN     "aceptoAvisoAt" TIMESTAMP(3),
ADD COLUMN     "avisoVersion" TEXT,
ADD COLUMN     "correo" TEXT,
ADD COLUMN     "creadoPorOrigen" "OrigenAutor" NOT NULL DEFAULT 'PANEL',
ADD COLUMN     "telefonoVerificadoAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "reservaciones" ADD COLUMN     "canceladaPorOrigen" "OrigenAutor",
ADD COLUMN     "creadaPorOrigen" "OrigenAutor" NOT NULL DEFAULT 'PANEL';

-- AlterTable
ALTER TABLE "movimientos_clases" ADD COLUMN     "porOrigen" "OrigenAutor";

-- CreateTable
CREATE TABLE "sesiones_socio" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "socioId" TEXT NOT NULL,
    "telefono" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "creadaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimoUsoAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "venceAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sesiones_socio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sesiones_socio_tokenHash_key" ON "sesiones_socio"("tokenHash");

-- CreateIndex
CREATE INDEX "sesiones_socio_tenantId_socioId_idx" ON "sesiones_socio"("tenantId", "socioId");

-- AddForeignKey
ALTER TABLE "sesiones_socio" ADD CONSTRAINT "sesiones_socio_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sesiones_socio" ADD CONSTRAINT "sesiones_socio_socioId_fkey" FOREIGN KEY ("socioId") REFERENCES "socios_gimnasio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

