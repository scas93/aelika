"use client";

import { useCallback, useState } from "react";
import { createUser, fetchUsers, updateUser, type Role, type TeamUser } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ordenarEquipo } from "../../ajustes/equipo/equipo-modelo";
import { ROL_GIMNASIO } from "../modelo";
import { Campo, Dialogo, ErrorBanner, Pill, SoloRoles, mensajeDe, useCarga } from "../ui";

export default function UsuariosGimnasioPage() {
  return (
    <SoloRoles roles={["DUENO"]}>
      <Usuarios />
    </SoloRoles>
  );
}

type Abierto =
  | { tipo: "alta" }
  | { tipo: "rol"; persona: TeamUser }
  | { tipo: "estado"; persona: TeamUser }
  | { tipo: "clave"; email: string; clave: string }
  | null;

function Usuarios() {
  const { user, token } = useSession();
  const { datos, error, cargar } = useCarga(useCallback(() => fetchUsers(token), [token]));
  const [abierto, setAbierto] = useState<Abierto>(null);
  const cerrar = () => setAbierto(null);

  return (
    <>
      <div className="gym-fila">
        <p className="gym-sub">Las personas que entran a este panel.</p>
        <button type="button" className="gym-btn" onClick={() => setAbierto({ tipo: "alta" })}>
          Agregar usuario
        </button>
      </div>
      <ErrorBanner texto={error} />
      {!datos ? (
        !error && <p className="gym-sub">Cargando...</p>
      ) : (
        <ul className="gym-lista">
          {ordenarEquipo(datos).map((p) => (
            <li key={p.id} style={{ flexWrap: "wrap" }}>
              <span>
                <b>{p.nombre}</b>
                <small>{p.email}</small>
              </span>
              <span className="gym-fila">
                <Pill>{ROL_GIMNASIO[p.rol]}</Pill>
                {!p.activo && <Pill color="pink">Desactivado</Pill>}
                {p.id !== user.id && p.rol !== "DUENO" && (
                  <>
                    <button type="button" className="gym-btn gym-btn--sec gym-btn--sm" onClick={() => setAbierto({ tipo: "rol", persona: p })}>
                      Cambiar rol
                    </button>
                    <button type="button" className="gym-btn gym-btn--sec gym-btn--sm" onClick={() => setAbierto({ tipo: "estado", persona: p })}>
                      {p.activo ? "Desactivar" : "Reactivar"}
                    </button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <section className="gym-panel">
        <h2>Qué puede hacer cada rol</h2>
        <p>
          <b>Operador.</b> Recepción. Ve «Hoy» con las clases del día.
        </p>
        <p>
          <b>Gerente.</b> Además administra clases, disciplinas y paquetes. No entra a Ajustes ni a Usuarios.
        </p>
        <p>
          <b>Dueño.</b> Es el administrador: ve todo, incluidos Ajustes y Usuarios.
        </p>
      </section>

      {abierto?.tipo === "alta" && (
        <Alta
          token={token}
          onClose={cerrar}
          onCreado={async (email, clave) => {
            setAbierto({ tipo: "clave", email, clave });
            await cargar();
          }}
        />
      )}
      {(abierto?.tipo === "rol" || abierto?.tipo === "estado") && (
        <Cambio
          tipo={abierto.tipo}
          persona={abierto.persona}
          token={token}
          onClose={cerrar}
          onListo={async () => {
            cerrar();
            await cargar();
          }}
        />
      )}
      {abierto?.tipo === "clave" && (
        <Dialogo
          titulo="Usuario creado"
          onClose={cerrar}
          pie={
            <button type="button" className="gym-btn" onClick={cerrar}>
              Entendido
            </button>
          }
        >
          <p>
            Comparte esta contraseña temporal con <b>{abierto.email}</b>. No se volverá a mostrar. Puede cambiarla desde «Cambiar contraseña».
          </p>
          <p className="gym-banner">
            <b style={{ fontFamily: "ui-monospace, monospace" }}>{abierto.clave}</b>
          </p>
          <button type="button" className="gym-link" onClick={() => void navigator.clipboard.writeText(abierto.clave)}>
            Copiar contraseña
          </button>
        </Dialogo>
      )}
    </>
  );
}

const ROLES_ASIGNABLES: Role[] = ["OPERADOR", "GERENTE"];

function Alta({ token, onClose, onCreado }: { token: string; onClose: () => void; onCreado: (email: string, clave: string) => Promise<void> }) {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [rol, setRol] = useState<Role>("OPERADOR");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      const creado = await createUser(token, { nombre: nombre.trim(), email: email.trim(), rol });
      await onCreado(creado.email, creado.temporaryPassword);
    } catch (err) {
      setError(mensajeDe(err, "No se pudo crear el usuario"));
      setGuardando(false);
    }
  }

  return (
    <Dialogo
      titulo="Agregar usuario"
      onClose={onClose}
      pie={
        <>
          <button type="button" className="gym-btn gym-btn--sec" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="forma-usuario" className="gym-btn" disabled={guardando || nombre.trim().length < 2 || !email.trim()}>
            Crear usuario
          </button>
        </>
      }
    >
      <p className="gym-sub">Al crearlo te mostramos una contraseña temporal para que se la compartas. No se envía ningún correo.</p>
      <form id="forma-usuario" onSubmit={crear} style={{ display: "contents" }}>
        <Campo etiqueta="Nombre">
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Ana Pérez" maxLength={120} />
        </Campo>
        <Campo etiqueta="Correo">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ana@correo.com" />
        </Campo>
        <Campo etiqueta="Rol">
          <select value={rol} onChange={(e) => setRol(e.target.value as Role)}>
            {ROLES_ASIGNABLES.map((r) => (
              <option key={r} value={r}>
                {ROL_GIMNASIO[r]}
              </option>
            ))}
          </select>
        </Campo>
        <ErrorBanner texto={error} />
      </form>
    </Dialogo>
  );
}

function Cambio({
  tipo,
  persona,
  token,
  onClose,
  onListo,
}: {
  tipo: "rol" | "estado";
  persona: TeamUser;
  token: string;
  onClose: () => void;
  onListo: () => Promise<void>;
}) {
  const nuevoRol: Role = persona.rol === "OPERADOR" ? "GERENTE" : "OPERADOR";
  const [error, setError] = useState<string | null>(null);
  const cambioRol = tipo === "rol";
  const titulo = cambioRol ? "Cambiar rol" : persona.activo ? "Desactivar usuario" : "Reactivar usuario";

  async function confirmar() {
    try {
      await updateUser(token, persona.id, cambioRol ? { rol: nuevoRol } : { activo: !persona.activo });
      await onListo();
    } catch (err) {
      setError(mensajeDe(err, "No se pudo actualizar el usuario"));
    }
  }

  return (
    <Dialogo
      titulo={titulo}
      onClose={onClose}
      pie={
        <>
          <button type="button" className="gym-btn gym-btn--sec" onClick={onClose}>
            Volver
          </button>
          <button type="button" className="gym-btn" onClick={confirmar}>
            {cambioRol ? `Cambiar a ${ROL_GIMNASIO[nuevoRol]}` : persona.activo ? "Desactivar" : "Reactivar"}
          </button>
        </>
      }
    >
      <p>
        {cambioRol
          ? `${persona.nombre} hoy es ${ROL_GIMNASIO[persona.rol]}.`
          : persona.activo
            ? `${persona.nombre} ya no podrá entrar al panel.`
            : `${persona.nombre} podrá volver a entrar al panel.`}
      </p>
      <ErrorBanner texto={error} />
    </Dialogo>
  );
}
