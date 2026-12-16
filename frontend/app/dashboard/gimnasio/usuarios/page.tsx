import { redirect } from "next/navigation";

/** La pantalla se movió a Ajustes: las direcciones guardadas siguen funcionando. */
export default function UsuariosAnterior() {
  redirect("/dashboard/gimnasio/ajustes/usuarios");
}
