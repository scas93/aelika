import { IconBuildingStore, IconCreditCard, IconPackage, IconUsers, type Icon } from "@tabler/icons-react";
import type { Role } from "@/lib/api";

export const AJUSTES_GIMNASIO = "/dashboard/gimnasio/ajustes";

/** Submódulos de Ajustes de un gimnasio y quién entra a cada uno (la API aplica las mismas reglas). */
export const SECCIONES: { href: string; label: string; descripcion: string; icon: Icon; roles: Role[] }[] = [
  { href: `${AJUSTES_GIMNASIO}/negocio`, label: "Negocio", descripcion: "Nombre, marca y cancelaciones", icon: IconBuildingStore, roles: ["DUENO"] },
  { href: `${AJUSTES_GIMNASIO}/paquetes`, label: "Paquetes", descripcion: "Precios, métodos de pago y límites", icon: IconPackage, roles: ["GERENTE", "DUENO"] },
  { href: `${AJUSTES_GIMNASIO}/pagos`, label: "Pagos", descripcion: "Conectar Stripe para cobrar con tarjeta", icon: IconCreditCard, roles: ["DUENO"] },
  { href: `${AJUSTES_GIMNASIO}/usuarios`, label: "Usuarios", descripcion: "Operadores, gerentes y dueño", icon: IconUsers, roles: ["DUENO"] },
];
