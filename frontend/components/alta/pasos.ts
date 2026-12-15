/**
 * Los pasos del alta, en orden. El recorrido toma de aquí el total y el título; para construir los pasos 4 a 9 se agrega su
 * pantalla en app/registrar-negocio/page.tsx (el backend decide en qué paso continúa cada cuenta).
 */
export const PASOS = [
  { numero: 1, titulo: "Crear cuenta" },
  { numero: 2, titulo: "Verificar correo" },
  { numero: 3, titulo: "Tu negocio" },
  { numero: 4, titulo: "Tu marca" },
  { numero: 5, titulo: "Cómo vendes" },
  { numero: 6, titulo: "Cómo cobras" },
  { numero: 7, titulo: "Cómo te enteras" },
  { numero: 8, titulo: "Tu plan" },
  { numero: 9, titulo: "Revisar y publicar" },
] as const;

export type NumeroPaso = (typeof PASOS)[number]["numero"];
