-- Gimnasio, etapa 3b (parte 2): pase de lista y cierre. Solo enums propios y columnas opcionales (o con valor por defecto) en
-- tablas del gimnasio; no toca Order, Payment ni enums compartidos y no agrega restricciones.

-- CreateEnum
CREATE TYPE "AsistenciaReservacion" AS ENUM ('ASISTIO', 'NO_ASISTIO');

-- CreateEnum
CREATE TYPE "OrigenMarca" AS ENUM ('PERSONA', 'SISTEMA');

-- AlterTable
ALTER TABLE "reservaciones" ADD COLUMN     "asistencia" "AsistenciaReservacion",
ADD COLUMN     "marcadaPor" "OrigenMarca",
ADD COLUMN     "marcadaPorId" TEXT,
ADD COLUMN     "marcadaAt" TIMESTAMP(3),
ADD COLUMN     "agregadaEnRecepcion" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "clases" ADD COLUMN     "listaCerradaAt" TIMESTAMP(3),
ADD COLUMN     "listaCerradaPor" "OrigenMarca",
ADD COLUMN     "listaCerradaPorId" TEXT,
ADD COLUMN     "listaReabiertaAt" TIMESTAMP(3),
ADD COLUMN     "listaReabiertaPorId" TEXT;
