import type { PrismaService } from '../prisma/prisma.service';

export const normalizarCorreo = (email: string) => email.trim().toLowerCase();

/**
 * Usuario por correo sin distinguir mayúsculas. Las cuentas anteriores pueden tener mayúsculas guardadas: primero la
 * coincidencia exacta (no cambia nada para ellas) y luego por minúsculas, solo si hay una sola.
 */
export async function buscarUsuarioPorCorreo(
  prisma: PrismaService,
  email: string,
) {
  const exacto = await prisma.user.findUnique({
    where: { email: email.trim() },
  });
  if (exacto) return exacto;
  const filas = await prisma.$queryRaw<
    { id: string }[]
  >`SELECT id FROM users WHERE lower(email) = ${normalizarCorreo(email)} LIMIT 2`;
  return filas.length === 1
    ? prisma.user.findUnique({ where: { id: filas[0].id } })
    : null;
}
