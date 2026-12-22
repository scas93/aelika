-- AlterTable
ALTER TABLE "compras_paquete" ADD COLUMN "esPrueba" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "intentos_pago_paquete" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "socioId" TEXT NOT NULL,
    "paqueteId" TEXT NOT NULL,
    "llave" TEXT NOT NULL,
    "nombrePaquete" TEXT NOT NULL,
    "precio" DECIMAL(10,2) NOT NULL,
    "clases" INTEGER,
    "vigenciaDias" INTEGER NOT NULL,
    "esPrueba" BOOLEAN NOT NULL DEFAULT false,
    "estado" "EstadoIntentoPago" NOT NULL DEFAULT 'PENDIENTE',
    "pendienteDe" TEXT,
    "stripePaymentIntentId" TEXT,
    "creadoAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "caducaAt" TIMESTAMP(3) NOT NULL,
    "pagadoAt" TIMESTAMP(3),
    "compraId" TEXT,
    "motivoReembolso" TEXT,
    "mensajeReembolso" TEXT,
    "stripeRefundId" TEXT,
    "reembolsadoAt" TIMESTAMP(3),
    "canceladoAt" TIMESTAMP(3),

    CONSTRAINT "intentos_pago_paquete_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "intentos_pago_paquete_pendienteDe_key" ON "intentos_pago_paquete"("pendienteDe");

-- CreateIndex
CREATE UNIQUE INDEX "intentos_pago_paquete_stripePaymentIntentId_key" ON "intentos_pago_paquete"("stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "intentos_pago_paquete_compraId_key" ON "intentos_pago_paquete"("compraId");

-- CreateIndex
CREATE INDEX "intentos_pago_paquete_tenantId_estado_caducaAt_idx" ON "intentos_pago_paquete"("tenantId", "estado", "caducaAt");

-- CreateIndex
CREATE INDEX "intentos_pago_paquete_tenantId_socioId_creadoAt_idx" ON "intentos_pago_paquete"("tenantId", "socioId", "creadoAt");

-- CreateIndex
CREATE INDEX "intentos_pago_paquete_tenantId_estado_reembolsadoAt_idx" ON "intentos_pago_paquete"("tenantId", "estado", "reembolsadoAt");

-- CreateIndex
CREATE UNIQUE INDEX "intentos_pago_paquete_tenantId_llave_key" ON "intentos_pago_paquete"("tenantId", "llave");

-- AddForeignKey
ALTER TABLE "intentos_pago_paquete" ADD CONSTRAINT "intentos_pago_paquete_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intentos_pago_paquete" ADD CONSTRAINT "intentos_pago_paquete_socioId_fkey" FOREIGN KEY ("socioId") REFERENCES "socios_gimnasio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intentos_pago_paquete" ADD CONSTRAINT "intentos_pago_paquete_compraId_fkey" FOREIGN KEY ("compraId") REFERENCES "compras_paquete"("id") ON DELETE SET NULL ON UPDATE CASCADE;
