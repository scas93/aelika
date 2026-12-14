-- Planes de Aelika, estado de cuenta de cada negocio y prueba gratis (fase 1: solo se guarda; no hay cobro ni pausa automáticos).
-- Todos los negocios existentes quedan en el plan por defecto, ACTIVA y sin fecha de fin: ninguno cambia su operación.
CREATE TYPE "EstadoCuenta" AS ENUM ('EN_PRUEBA', 'ACTIVA', 'PAUSADA');

CREATE TABLE "planes_aelika" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "precioMensual" DECIMAL(10,2) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "porDefecto" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "planes_aelika_pkey" PRIMARY KEY ("id")
);

-- A lo más un plan por defecto (índice parcial: Prisma no lo expresa en el schema).
CREATE UNIQUE INDEX "planes_aelika_un_solo_por_defecto" ON "planes_aelika" ("porDefecto") WHERE "porDefecto";

CREATE TABLE "plataforma_config" (
    "id" TEXT NOT NULL,
    "pruebaActiva" BOOLEAN NOT NULL DEFAULT true,
    "pruebaDias" INTEGER NOT NULL DEFAULT 15,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "plataforma_config_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cuenta_cambios" (
    "id" TEXT NOT NULL,
    "entidad" TEXT NOT NULL,
    "entidadId" TEXT,
    "negocioId" TEXT,
    "campo" TEXT NOT NULL,
    "anterior" TEXT,
    "nuevo" TEXT,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cuenta_cambios_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "cuenta_cambios_negocioId_createdAt_idx" ON "cuenta_cambios"("negocioId", "createdAt");
CREATE INDEX "cuenta_cambios_entidad_entidadId_createdAt_idx" ON "cuenta_cambios"("entidad", "entidadId", "createdAt");

-- Plan por defecto y configuración global (placeholders: nombre y precio los cambia el operador por /platform/planes).
INSERT INTO "planes_aelika" ("id", "nombre", "precioMensual", "activo", "porDefecto", "updatedAt")
VALUES ('00000000-0000-4000-8000-0000000000a1', 'Plan Aelika', 0.00, true, true, CURRENT_TIMESTAMP);
INSERT INTO "plataforma_config" ("id", "pruebaActiva", "pruebaDias", "updatedAt")
VALUES ('global', true, 15, CURRENT_TIMESTAMP);

ALTER TABLE "tenants"
  ADD COLUMN "planId" TEXT,
  ADD COLUMN "estadoCuenta" "EstadoCuenta" NOT NULL DEFAULT 'ACTIVA',
  ADD COLUMN "pruebaTerminaAt" TIMESTAMP(3);

-- Negocios existentes: plan por defecto, ACTIVA (default de la columna), sin fecha de fin.
UPDATE "tenants" SET "planId" = '00000000-0000-4000-8000-0000000000a1';

ALTER TABLE "tenants" ADD CONSTRAINT "tenants_planId_fkey" FOREIGN KEY ("planId") REFERENCES "planes_aelika"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
