"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { fetchCurrentUser, type CurrentUser } from "./api";
import { urlLoginConDestino } from "./destino-login";
import { clearSession, EVENTO_TIPO_NO_SOPORTADO, loadSession } from "./session";
import { TIPO_DESCONOCIDO, TIPO_GIMNASIO } from "./tipos-negocio";

interface SessionContextValue {
  user: CurrentUser;
  token: string;
  logout: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [value, setValue] = useState<SessionContextValue | null>(null);
  const token = value?.token;
  // La API rechazó al negocio por tipo no soportado: se queda marcado aunque la revalidación traiga de nuevo el tipo que el panel conoce.
  const [tipoRechazado, setTipoRechazado] = useState(false);

  useEffect(() => {
    const alRechazar = () => setTipoRechazado(true);
    window.addEventListener(EVENTO_TIPO_NO_SOPORTADO, alRechazar);
    return () => window.removeEventListener(EVENTO_TIPO_NO_SOPORTADO, alRechazar);
  }, []);

  // Solo una sesión con negocio se marca; una sin negocio (administrador de plataforma) queda tal cual.
  const efectivo = useMemo(() => {
    // En un gimnasio un rechazo es lo esperado (sus rutas cerradas): no lo convierte en «tipo desconocido».
    if (!value || !tipoRechazado || !value.user.tenant || value.user.tenant.tipoStorefront === TIPO_GIMNASIO) return value;
    return { ...value, user: { ...value.user, tenant: { ...value.user.tenant, tipoStorefront: TIPO_DESCONOCIDO } } };
  }, [value, tipoRechazado]);

  useEffect(() => {
    const session = loadSession();
    // Sin sesión o con sesión inválida: al login recordando a dónde iba. El cierre voluntario (logout) va a /login a secas.
    const aLogin = () => router.replace(urlLoginConDestino(window.location.pathname, window.location.search));
    if (!session) {
      aLogin();
      return;
    }

    fetchCurrentUser(session.accessToken)
      .then((user) => {
        setValue({
          user,
          token: session.accessToken,
          logout: () => {
            clearSession();
            router.push("/login");
          },
        });
      })
      .catch(() => {
        clearSession();
        aLogin();
      });
  }, [router]);

  // Revalida al navegar y al volver a la pestaña: si el Dueño cambió el rol o desactivó al usuario, la nav y las páginas lo
  // reflejan en la siguiente navegación (la API ya lo aplica en cada petición). Un 401 lo maneja request() (va al login).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const revalidar = () =>
      fetchCurrentUser(token)
        .then((user) => {
          if (cancelled) return;
          setValue((v) => (v && JSON.stringify(v.user) !== JSON.stringify(user) ? { ...v, user } : v));
        })
        .catch(() => {});
    revalidar();
    const alVolver = () => {
      if (document.visibilityState === "visible") revalidar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [token, pathname]);

  if (!efectivo) {
    return (
      <main className="flex flex-1 items-center justify-center p-8 text-sm text-black/60 dark:text-white/60">
        Cargando...
      </main>
    );
  }

  return <SessionContext.Provider value={efectivo}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession debe usarse dentro de SessionProvider");
  }
  return ctx;
}
