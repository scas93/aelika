import { ApiError } from "@/lib/api";

const SIN_CONEXION = "Parece que no hay conexión. Lo que escribiste sigue aquí.";
const FALLA_SERVIDOR = "Tuvimos un problema de nuestro lado. Lo que escribiste sigue aquí.";

/** `reintentable`: falló la red o el servidor (no los datos), así que se ofrece «Reintentar» tal cual. */
export interface ErrorAlta {
  mensaje: string;
  reintentable: boolean;
}

export function errorDeAlta(err: unknown): ErrorAlta {
  if (!(err instanceof ApiError)) return { mensaje: SIN_CONEXION, reintentable: true };
  if (err.status >= 500) return { mensaje: FALLA_SERVIDOR, reintentable: true };
  return { mensaje: err.message, reintentable: false };
}
