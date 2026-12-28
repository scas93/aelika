import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import LogoCard, { MSG_LOGO_DANADO, MSG_LOGO_PESO, MSG_LOGO_TIPO } from "./logo-card";
import * as api from "@/lib/api";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof api>()),
  guardarLogoGimnasio: vi.fn(),
  quitarLogoGimnasio: vi.fn(),
}));

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => "blob:elegido");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const base: api.AjustesGimnasio = { nombre: "Gym Uno", colorMarca: "AZUL", horasCancelacion: 12, direccion: null, telefono: null, horario: api.horarioSemanaVacio(), logoUrl: null, logoFondo: null };
const onGuardado = vi.fn();
const pintar = (extra: Partial<api.AjustesGimnasio> = {}) => render(<LogoCard ajustes={{ ...base, ...extra }} token="t" onGuardado={onGuardado} />);
const elegir = (archivo: File) => fireEvent.change(screen.getByLabelText("Archivo del logo"), { target: { files: [archivo] } });
const png = () => new File(["x"], "logo.png", { type: "image/png" });
const clic = async (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("logo del gimnasio en Ajustes", () => {
  it("rechaza tipo y peso sin subir nada, y avisa si la imagen está dañada", () => {
    pintar();
    elegir(new File(["x"], "a.svg", { type: "image/svg+xml" }));
    expect(screen.getByText(MSG_LOGO_TIPO)).toBeTruthy();
    const grande = png();
    Object.defineProperty(grande, "size", { value: 6 * 1024 * 1024 });
    elegir(grande);
    expect(screen.getByText(MSG_LOGO_PESO)).toBeTruthy();
    elegir(png());
    fireEvent.error(screen.getByTestId("logo-gimnasio"));
    expect(screen.getByText(MSG_LOGO_DANADO)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar logo" })).toBeNull();
    expect(api.guardarLogoGimnasio).not.toHaveBeenCalled();
  });

  it("muestra la vista previa antes de guardar y guarda archivo y fondo", async () => {
    vi.mocked(api.guardarLogoGimnasio).mockResolvedValue({ ...base, logoUrl: "https://x/logo.png", logoFondo: "OSCURO" });
    pintar();
    elegir(png());
    expect(screen.getByTestId("logo-gimnasio").getAttribute("src")).toBe("blob:elegido");
    expect(api.guardarLogoGimnasio).not.toHaveBeenCalled();
    await clic("Oscuro");
    await clic("Guardar logo");
    expect(vi.mocked(api.guardarLogoGimnasio).mock.calls[0].slice(2)).toEqual(["OSCURO"]);
    expect(onGuardado).toHaveBeenCalledWith({ logoUrl: "https://x/logo.png", logoFondo: "OSCURO" });
  });

  it("con logo guardado permite quitarlo", async () => {
    vi.mocked(api.quitarLogoGimnasio).mockResolvedValue(base);
    pintar({ logoUrl: "https://x/logo.png", logoFondo: "CLARO" });
    await clic("Quitar logo");
    expect(onGuardado).toHaveBeenCalledWith({ logoUrl: null, logoFondo: null });
  });
});
