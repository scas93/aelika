"use client";

import { useCallback, useState } from "react";
import { createUser, fetchUsers, updateUser, type Role, type TeamUser } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ordenarEquipo } from "../../../ajustes/equipo/equipo-modelo";
import { ROL_GIMNASIO } from "../../modelo";
import { Campo, ENLACE, ErrorBanner, SoloRoles, TEXTO_SUAVE, mensajeDe, useCarga } from "../../ui";
import VolverAjustesLink from "../../../ajustes/volver-link";
import { AJUSTES_GIMNASIO } from "../secciones";
import Badge from "../../../_components/Badge";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";
import MenuAcciones from "../../../_components/MenuAcciones";
import Modal from "../../../_components/Modal";

export default function UsuariosGimnasioPage() {
  return (
    <div className="flex flex-col gap-4">
      <VolverAjustesLink href={AJUSTES_GIMNASIO} />
      <SoloRoles roles={["DUENO"]}>
        <Usuarios />
      </SoloRoles>
    </div>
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
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className={TEXTO_SUAVE}>Las personas que entran a este panel.</p>
        <Button size="barra" className="shrink-0" onClick={() => setAbierto({ tipo: "alta" })}>
          Agregar usuario
        </Button>
      </div>
      <ErrorBanner texto={error} />
      {!datos ? (
        !error && <p className={TEXTO_SUAVE}>Cargando...</p>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <ul className="divide-y divide-admin-border">
            {ordenarEquipo(datos).map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                <span className={`min-w-0 flex-1 ${p.activo ? "" : "opacity-50"}`}>
                  <span className="block truncate text-[15px] font-semibold text-admin-ink">{p.nombre}</span>
                  <span className={`block truncate ${TEXTO_SUAVE}`}>{p.email}</span>
                </span>
                <span className="flex flex-wrap justify-end gap-2">
                  <Badge>{ROL_GIMNASIO[p.rol]}</Badge>
                  {!p.activo && <Badge>Desactivado</Badge>}
                </span>
                <span className="flex w-8 shrink-0 justify-center">
                  {p.id !== user.id && p.rol !== "DUENO" && (
                    <MenuAcciones
                      label={`Acciones de ${p.nombre}`}
                      acciones={[
                        { label: "Cambiar rol", onClick: () => setAbierto({ tipo: "rol", persona: p }) },
                        { label: p.activo ? "Desactivar" : "Reactivar", onClick: () => setAbierto({ tipo: "estado", persona: p }) },
                      ]}
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="flex flex-col gap-2 text-sm text-admin-ink">
        <h2 className="text-base font-bold">Qué puede hacer cada rol</h2>
        <p>
          <b>Operador.</b> Recepción. Ve «Hoy» y «Socios»: agrega socios y registra compras.
        </p>
        <p>
          <b>Gerente.</b> Además administra clases y disciplinas, corrige socios y deshace o anula compras. Entra a Ajustes solo para los Paquetes; no entra a Usuarios.
        </p>
        <p>
          <b>Dueño.</b> Es el administrador: ve todo, incluidos Ajustes y Usuarios.
        </p>
      </Card>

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
        <Modal
          open
          title="Usuario creado"
          onClose={cerrar}
          footer={<Button onClick={cerrar}>Entendido</Button>}
        >
          <p className={TEXTO_SUAVE}>
            Comparte esta contraseña temporal con <b className="text-admin-ink">{abierto.email}</b>. No se volverá a mostrar. Puede cambiarla desde «Cambiar contraseña».
          </p>
          <p className="rounded-[var(--radius-admin-control)] border border-admin-border px-3 py-2 font-mono text-sm text-admin-ink">{abierto.clave}</p>
          <button type="button" className={`self-start ${ENLACE}`} onClick={() => void navigator.clipboard.writeText(abierto.clave)}>
            Copiar contraseña
          </button>
        </Modal>
      )}
    </div>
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
    <Modal
      open
      title="Agregar usuario"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="forma-usuario" disabled={guardando || nombre.trim().length < 2 || !email.trim()}>
            Crear usuario
          </Button>
        </>
      }
    >
      <p className={TEXTO_SUAVE}>Al crearlo te mostramos una contraseña temporal para que se la compartas. No se envía ningún correo.</p>
      <form id="forma-usuario" onSubmit={crear} className="flex flex-col gap-3">
        <Campo etiqueta="Nombre">
          <input className="admin-input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Ana Pérez" maxLength={120} />
        </Campo>
        <Campo etiqueta="Correo">
          <input className="admin-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ana@correo.com" />
        </Campo>
        <Campo etiqueta="Rol">
          <select className="admin-input" value={rol} onChange={(e) => setRol(e.target.value as Role)}>
            {ROLES_ASIGNABLES.map((r) => (
              <option key={r} value={r}>
                {ROL_GIMNASIO[r]}
              </option>
            ))}
          </select>
        </Campo>
        <ErrorBanner texto={error} />
      </form>
    </Modal>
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
    <Modal
      open
      title={titulo}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Volver
          </Button>
          <Button variant={!cambioRol && persona.activo ? "danger" : "primary"} onClick={confirmar}>
            {cambioRol ? `Cambiar a ${ROL_GIMNASIO[nuevoRol]}` : persona.activo ? "Desactivar" : "Reactivar"}
          </Button>
        </>
      }
    >
      <p className={TEXTO_SUAVE}>
        {cambioRol
          ? `${persona.nombre} hoy es ${ROL_GIMNASIO[persona.rol]}.`
          : persona.activo
            ? `${persona.nombre} ya no podrá entrar al panel.`
            : `${persona.nombre} podrá volver a entrar al panel.`}
      </p>
      <ErrorBanner texto={error} />
    </Modal>
  );
}
