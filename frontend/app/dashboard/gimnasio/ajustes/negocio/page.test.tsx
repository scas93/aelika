import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import Pagina from "./page";
import * as api from "@/lib/api";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof api>()),
  fetchAjustesGimnasio: vi.fn(),
  guardarAjustesGimnasio: vi.fn(),
}));
const sesion = { token: "t", rol: "DUENO" };
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ ...sesion, user: { rol: sesion.rol } }) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  sesion.rol = "DUENO";
});

const datos = () => ({ nombre: "Gym Uno", colorMarca: null, horasCancelacion: 12, direccion: "Av. Uno 10", telefono: "5512345678", horario: api.horarioSemanaVacio() });

describe("Ajustes › Negocio del gimnasio: recepción", () => {
  it("muestra lo guardado y manda vacío lo que se borra", async () => {
    vi.mocked(api.fetchAjustesGimnasio).mockResolvedValue(datos());
    vi.mocked(api.guardarAjustesGimnasio).mockResolvedValue({ ...datos(), telefono: null });
    render(<Pagina />);
    const telefono = (await screen.findByLabelText("Teléfono de recepción")) as HTMLInputElement;
    expect(telefono.value).toBe("5512345678");
    expect((screen.getByLabelText("Dirección") as HTMLInputElement).value).toBe("Av. Uno 10");
    expect(screen.getByText("Horario de recepción")).toBeTruthy();
    fireEvent.change(telefono, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await screen.findByText("Cambios guardados.");
    expect(vi.mocked(api.guardarAjustesGimnasio).mock.calls[0][1]).toMatchObject({ telefono: "", direccion: "Av. Uno 10" });
  });

  it("enseña el rechazo del servidor", async () => {
    vi.mocked(api.fetchAjustesGimnasio).mockResolvedValue(datos());
    vi.mocked(api.guardarAjustesGimnasio).mockRejectedValue(new api.ApiError("Escribe un teléfono mexicano de 10 dígitos.", 400));
    render(<Pagina />);
    fireEvent.change(await screen.findByLabelText("Teléfono de recepción"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByText(/10 dígitos/)).toBeTruthy();
  });

  it("Gerente y Operador no ven los datos", () => {
    for (const rol of ["GERENTE", "OPERADOR"]) {
      sesion.rol = rol;
      render(<Pagina />);
      expect(screen.queryByLabelText("Teléfono de recepción")).toBeNull();
      cleanup();
    }
    expect(api.fetchAjustesGimnasio).not.toHaveBeenCalled();
  });
});
