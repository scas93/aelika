-- Gimnasio, etapa 5b: reembolsos desde el panel, reembolsos hechos fuera de Aelika y disputas. Solo aditiva.

-- CreateEnum
CREATE TYPE "EstadoDisputa" AS ENUM ('ABIERTA', 'GANADA', 'PERDIDA');

-- AlterTable
ALTER TABLE "intentos_pago_paquete"
  ADD COLUMN "reembolsoSolicitadoAt" TIMESTAMP(3),
  ADD COLUMN "reembolsoSolicitadoPorId" TEXT,
  ADD COLUMN "reembolsoMotivo" TEXT,
  ADD COLUMN "reembolsoVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reembolsoError" TEXT,
  ADD COLUMN "reembolsoExternoAt" TIMESTAMP(3),
  ADD COLUMN "reembolsoExternoMonto" DECIMAL(10,2),
  ADD COLUMN "disputaEstado" "EstadoDisputa",
  ADD COLUMN "stripeDisputeId" TEXT,
  ADD COLUMN "disputaMotivo" TEXT,
  ADD COLUMN "disputaAbiertaAt" TIMESTAMP(3),
  ADD COLUMN "disputaCerradaAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "intentos_pago_paquete_tenantId_pagadoAt_idx" ON "intentos_pago_paquete"("tenantId", "pagadoAt");

-- CreateIndex
CREATE INDEX "compras_paquete_tenantId_origen_confirmadaAt_idx" ON "compras_paquete"("tenantId", "origen", "confirmadaAt");
