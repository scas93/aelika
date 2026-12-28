-- Aditiva: fondo detrás del logo en la tienda de un gimnasio. Ningún dato existente cambia.
CREATE TYPE "FondoLogo" AS ENUM ('CLARO', 'OSCURO');
ALTER TABLE "tenants" ADD COLUMN "logoFondo" "FondoLogo";
