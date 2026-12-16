-- Gimnasio, etapa 1 (catálogo). Solo agrega: una columna con valor por defecto y cuatro tablas nuevas.
-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "horasCancelacionGimnasio" INTEGER NOT NULL DEFAULT 12;

-- CreateTable
CREATE TABLE "paquetes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "clases" INTEGER,
    "vigenciaDias" INTEGER NOT NULL DEFAULT 30,
    "precio" DECIMAL(10,2) NOT NULL,
    "aceptaTarjeta" BOOLEAN NOT NULL,
    "aceptaEfectivo" BOOLEAN NOT NULL,
    "limitePorPersona" INTEGER,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "masElegido" BOOLEAN NOT NULL DEFAULT false,
    "esPrueba" BOOLEAN NOT NULL DEFAULT false,
    "orden" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "paquetes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disciplinas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "eliminadaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disciplinas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "series_clases" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "disciplinaId" TEXT NOT NULL,
    "dias" INTEGER[],
    "hora" TEXT NOT NULL,
    "duracionMinutos" INTEGER NOT NULL,
    "cupo" INTEGER NOT NULL,
    "instructor" TEXT NOT NULL,
    "fechaInicio" DATE NOT NULL,
    "fechaFin" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "series_clases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clases" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "disciplinaId" TEXT NOT NULL,
    "serieId" TEXT,
    "fechaSerie" DATE,
    "inicio" TIMESTAMP(3) NOT NULL,
    "duracionMinutos" INTEGER NOT NULL,
    "cupo" INTEGER NOT NULL,
    "ocupados" INTEGER NOT NULL DEFAULT 0,
    "instructor" TEXT NOT NULL,
    "excepcion" BOOLEAN NOT NULL DEFAULT false,
    "canceladaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "paquetes_tenantId_orden_idx" ON "paquetes"("tenantId", "orden");

-- CreateIndex
CREATE INDEX "disciplinas_tenantId_idx" ON "disciplinas"("tenantId");

-- CreateIndex
CREATE INDEX "series_clases_tenantId_idx" ON "series_clases"("tenantId");

-- CreateIndex
CREATE INDEX "clases_tenantId_inicio_idx" ON "clases"("tenantId", "inicio");

-- CreateIndex
CREATE UNIQUE INDEX "clases_serieId_fechaSerie_key" ON "clases"("serieId", "fechaSerie");

-- AddForeignKey
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disciplinas" ADD CONSTRAINT "disciplinas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_clases" ADD CONSTRAINT "series_clases_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_clases" ADD CONSTRAINT "series_clases_disciplinaId_fkey" FOREIGN KEY ("disciplinaId") REFERENCES "disciplinas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clases" ADD CONSTRAINT "clases_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clases" ADD CONSTRAINT "clases_disciplinaId_fkey" FOREIGN KEY ("disciplinaId") REFERENCES "disciplinas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clases" ADD CONSTRAINT "clases_serieId_fkey" FOREIGN KEY ("serieId") REFERENCES "series_clases"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Una sola clase de prueba y un solo «Más elegido» por negocio.
CREATE UNIQUE INDEX "paquetes_una_prueba_por_negocio" ON "paquetes" ("tenantId") WHERE "esPrueba";
CREATE UNIQUE INDEX "paquetes_un_mas_elegido_por_negocio" ON "paquetes" ("tenantId") WHERE "masElegido";
