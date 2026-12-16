"use client";

import Link from "next/link";
import { useSession } from "@/lib/session-context";
import { navGimnasio } from "../../nav-items";

/** En teléfono, lo que no cabe en las pestañas de abajo. */
export default function MasPage() {
  const { user } = useSession();
  return (
    <ul className="gym-lista">
      {navGimnasio(user.rol)
        .filter((i) => i.descripcion)
        .map((i) => (
          <li key={i.href}>
            <Link href={i.href} style={{ display: "block", width: "100%" }}>
              <b>{i.label}</b>
              <small>{i.descripcion}</small>
            </Link>
          </li>
        ))}
    </ul>
  );
}
