-- Marca del negocio (color principal) y paso pendiente del alta. Solo agrega columnas vacías: ningún negocio existente cambia
-- (colorMarca NULL = «sin configurar», que se ve como Tinta y sin círculo de iniciales).

CREATE TYPE "ColorMarca" AS ENUM ('AZUL', 'VIOLETA', 'ROSA', 'TINTA');

ALTER TABLE "tenants" ADD COLUMN "colorMarca" "ColorMarca";
ALTER TABLE "tenants" ADD COLUMN "pasoAlta" INTEGER;
