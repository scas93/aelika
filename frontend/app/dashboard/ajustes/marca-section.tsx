"use client";

import { useCallback, useEffect, useState } from "react";
import { actualizarMarca, ApiError, fetchMarca, type MarcaNegocio } from "@/lib/api";
import { colorDeMarca, type ColorMarca } from "@/lib/marca";
import CampoLogo from "@/components/marca/campo-logo";
import SelectorColor from "@/components/marca/selector-color";
import { useLogo } from "@/components/marca/use-logo";
import VistaPreviaTienda from "@/components/marca/vista-previa";
import Card from "../_components/Card";
import Button from "../_components/Button";

/** Logo y color de la tienda. Los cambia el Admin; el Gerente solo los ve. */
export default function MarcaSection({ token, puedeEditar }: { token: string; puedeEditar: boolean }) {
  const [marca, setMarca] = useState<MarcaNegocio | null>(null);
  const [color, setColor] = useState<ColorMarca>("TINTA");
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const logo = useLogo(token, setMarca);

  const cargar = useCallback(async () => {
    try {
      const m = await fetchMarca(token);
      setErrorCarga(null);
      setMarca(m);
      setColor(colorDeMarca(m.colorMarca));
    } catch (err) {
      setErrorCarga(err instanceof ApiError ? err.message : "No se pudo cargar la marca del negocio");
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      setMarca(await actualizarMarca(token, { colorMarca: color }));
      setGuardado(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo guardar el color. Revisa tu conexión.");
    } finally {
      setGuardando(false);
    }
  }

  if (errorCarga) {
    return (
      <Card>
        <p role="alert" className="text-sm text-red-600">
          {errorCarga}{" "}
          <button type="button" className="underline" onClick={() => void cargar()}>
            Reintentar
          </button>
        </p>
      </Card>
    );
  }
  if (!marca) return <p className="text-sm text-admin-ink-soft">Cargando...</p>;

  // El color solo aplica a la tienda de menudeo; en los demás tipos de negocio solo existe el logo.
  const conTienda = marca.tipoStorefront === "RETAIL_B2C";

  return (
    <Card className="flex flex-col gap-5 text-admin-ink">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold">Tu marca</h2>
        <p className="text-sm text-admin-ink-soft">
          {conTienda ? "El logo y el color con los que tus clientes ven tu tienda." : "El logo de tu negocio."}
          {!puedeEditar && " Solo el Admin puede cambiarlos."}
        </p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Logo</span>
            <CampoLogo nombre={marca.nombre} logoUrl={marca.logoUrl} logo={puedeEditar ? logo : undefined} />
          </div>
          {conTienda && (
            <div className="flex flex-col items-start gap-2">
              <span className="text-sm font-semibold" aria-hidden="true">
                Color principal
              </span>
              <SelectorColor
                valor={color}
                disabled={!puedeEditar}
                onChange={(c) => {
                  setColor(c);
                  setGuardado(false);
                }}
              />
              {puedeEditar && (
                <Button type="button" variant="primary" disabled={guardando} onClick={() => void guardar()}>
                  {guardando ? "Guardando..." : "Guardar color"}
                </Button>
              )}
              {guardado && <p className="text-sm text-admin-green">Color guardado. Ya se ve en tu tienda.</p>}
              {error && (
                <p role="alert" className="text-sm text-red-600">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
        {conTienda && <VistaPreviaTienda nombre={marca.nombre} slug={marca.slug} logoUrl={marca.logoUrl} color={color} />}
      </div>
    </Card>
  );
}
