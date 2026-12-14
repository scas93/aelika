-- Alta autoservicio por pasos. Solo agrega: ninguna fila existente cambia.

-- Giro que elige el alta autoservicio de menudeo. Los valores anteriores no cambian.
ALTER TYPE "GiroNegocio" ADD VALUE IF NOT EXISTS 'RETAIL';

-- Cuentas con correo verificado que todavía no crean su negocio. No son usuarios ni tenants.
CREATE TABLE "cuentas_sin_negocio" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cuentas_sin_negocio_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cuentas_sin_negocio_email_key" ON "cuentas_sin_negocio"("email");
