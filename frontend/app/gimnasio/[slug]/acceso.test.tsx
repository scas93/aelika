import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import Acceso from "./acceso";

const TEL = "5512345678";
const onEntrar = vi.fn();
const onSalir = vi.fn();

type Respuesta = [number, object];
/** Cada ruta responde en orden; la última respuesta se repite. */
function api(rutas: Record<string, Respuesta[]>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
    const ruta = String(entrada).split("/acceso/")[1];
    const cola = rutas[ruta] ?? (ruta === "pedir-codigo" ? [[200, { ok: true, reenviarEnSegundos: 60 }]] : []);
    const [status, cuerpo] = cola.length > 1 ? cola.shift()! : cola[0];
    return new Response(JSON.stringify(cuerpo), { status });
  });
}
const no = (message: string, status = 401, extra: object = {}): Respuesta => [status, { message, ...extra }];

const pantalla = () => render(<Acceso slug="somara" gimnasio="Somara Gym" ligaAviso="/aviso" onEntrar={onEntrar} onSalir={onSalir} />);
const casilla = (n: number) => screen.getByLabelText(`Dígito ${n}`) as HTMLInputElement;
const valores = () => [1, 2, 3, 4, 5, 6].map((n) => casilla(n).value).join("");
const boton = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;

async function alCodigo() {
  pantalla();
  fireEvent.change(screen.getByLabelText("Tu número de WhatsApp"), { target: { value: TEL } });
  fireEvent.click(boton("Enviar código por WhatsApp"));
  await screen.findByRole("group", { name: "Código de 6 dígitos" });
}
async function enviarCodigo(codigo = "123456") {
  fireEvent.change(casilla(1), { target: { value: codigo } });
  await act(async () => {
    fireEvent.click(boton("Continuar"));
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  onEntrar.mockClear();
  onSalir.mockClear();
});

describe("casillas del código", () => {
  it("teclado numérico, avance al escribir y retroceso al borrar", async () => {
    api({});
    await alCodigo();
    expect(casilla(1).getAttribute("inputmode")).toBe("numeric");
    expect(casilla(1).getAttribute("autocomplete")).toBe("one-time-code");
    expect(document.activeElement).toBe(casilla(1));
    fireEvent.change(casilla(1), { target: { value: "4" } });
    expect(document.activeElement).toBe(casilla(2));
    fireEvent.change(casilla(2), { target: { value: "8" } });
    expect(boton("Continuar").disabled).toBe(true);
    // En una casilla vacía, borrar regresa y limpia la anterior.
    fireEvent.keyDown(casilla(3), { key: "Backspace" });
    expect(document.activeElement).toBe(casilla(2));
    expect(valores()).toBe("4");
    // El mismo dígito sobre una casilla llena avanza.
    fireEvent.keyDown(casilla(1), { key: "4" });
    expect(document.activeElement).toBe(casilla(2));
    fireEvent.change(casilla(2), { target: { value: "a" } });
    expect(valores()).toBe("4");
  });

  it("pegar el código completo (desde cualquier casilla) y el autocompletado llenan las seis", async () => {
    api({});
    await alCodigo();
    fireEvent.paste(casilla(3), { clipboardData: { getData: () => "Tu código es 482 913" } });
    expect(valores()).toBe("482913");
    expect(boton("Continuar").disabled).toBe(false);
    fireEvent.change(casilla(1), { target: { value: "" } });
    fireEvent.change(casilla(1), { target: { value: "000111" } });
    expect(valores()).toBe("000111");
  });
});

describe("estados del código", () => {
  it("incorrecto: aviso, casillas abiertas y el aviso se quita al corregir", async () => {
    api({ verificar: [no("Ese código no coincide. Revísalo o pide otro.")] });
    await alCodigo();
    await enviarCodigo();
    expect(screen.getByRole("alert").textContent).toContain("Ese código no coincide");
    expect(casilla(1).disabled).toBe(false);
    expect(casilla(1).getAttribute("aria-invalid")).toBe("true");
    expect(boton("Reenviar código en 60 s").disabled).toBe(true);
    fireEvent.change(casilla(6), { target: { value: "7" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["El código venció. Pide uno nuevo.", "Tu código venció"],
    ["Este código quedó bloqueado por demasiados intentos. Pide uno nuevo.", "Agotaste tus intentos"],
  ])("%s → casillas bloqueadas y «Pedir otro código» al terminar la cuenta", async (mensaje, titulo) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api({ verificar: [no(mensaje)] });
    await alCodigo();
    await enviarCodigo();
    expect(screen.getByRole("alert").textContent).toContain(titulo);
    expect(casilla(1).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Continuar" })).toBeNull();
    expect(boton("Pedir otro código en 60 s").disabled).toBe(true);
    for (let s = 0; s < 60; s++) await act(() => vi.advanceTimersByTimeAsync(1000));
    await act(async () => {
      fireEvent.click(boton("Pedir otro código"));
    });
    expect(casilla(1).disabled).toBe(false);
    expect(valores()).toBe("");
    expect(document.activeElement).toBe(casilla(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tope al pedir: aviso con el mensaje y el botón se suelta al cambiar de número", async () => {
    api({ "pedir-codigo": [no("Se pidieron demasiados códigos. Intenta de nuevo en 1 hora o pregunta en recepción.", 429)] });
    pantalla();
    const campo = screen.getByLabelText("Tu número de WhatsApp");
    fireEvent.change(campo, { target: { value: TEL } });
    fireEvent.click(boton("Enviar código por WhatsApp"));
    expect((await screen.findByRole("alert")).textContent).toContain("Demasiadas solicitudes");
    expect(boton("Enviar código por WhatsApp").disabled).toBe(true);
    fireEvent.change(campo, { target: { value: "5598765432" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(boton("Enviar código por WhatsApp").disabled).toBe(false);
  });

  it("la espera entre códigos se ve como cuenta regresiva en el botón", async () => {
    api({ "pedir-codigo": [no("Espera 42 segundos para pedir otro código.", 429, { reintentarEnSegundos: 42 })] });
    pantalla();
    fireEvent.change(screen.getByLabelText("Tu número de WhatsApp"), { target: { value: TEL } });
    fireEvent.click(boton("Enviar código por WhatsApp"));
    expect((await screen.findByRole("alert")).textContent).toContain("Espera un momento");
    expect(boton("Enviar código en 42 s").disabled).toBe(true);
  });

  it("un teléfono mal escrito se dice bajo el campo", async () => {
    api({ "pedir-codigo": [no("Escribe un teléfono mexicano de 10 dígitos.", 400)] });
    pantalla();
    const campo = screen.getByLabelText("Tu número de WhatsApp");
    fireEvent.change(campo, { target: { value: "55" } });
    fireEvent.click(boton("Enviar código por WhatsApp"));
    await screen.findByRole("alert");
    expect(campo.getAttribute("aria-invalid")).toBe("true");
  });
});

describe("registro, «¿Eres…?» y recepción", () => {
  it("registro: errores bajo su campo, casilla obligatoria y entra", async () => {
    const espia = api({ verificar: [[200, { paso: "REGISTRAR" }]], registro: [[200, { entro: true }]] });
    await alCodigo();
    await enviarCodigo();
    expect(boton("Crear cuenta").disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "mal" } });
    fireEvent.click(boton("Crear cuenta"));
    expect(screen.getByLabelText("Nombre y apellido").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Correo").getAttribute("aria-invalid")).toBe("true");
    expect(espia.mock.calls.some((c) => String(c[0]).endsWith("/registro"))).toBe(false);
    fireEvent.change(screen.getByLabelText("Nombre y apellido"), { target: { value: "Ricardo Flores" } });
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "" } });
    await act(async () => {
      fireEvent.click(boton("Crear cuenta"));
    });
    expect(onEntrar).toHaveBeenCalled();
    const cuerpo = JSON.parse(String(espia.mock.calls.at(-1)![1]!.body));
    expect(cuerpo).toEqual({ nombre: "Ricardo Flores", acepta: true });
  });

  it("«¿Eres…?» muestra avatar y terminación; «No soy yo» manda a recepción", async () => {
    api({ verificar: [[200, { paso: "CONFIRMAR", nombre: "Mariana L.", pideAviso: false }]], confirmar: [[200, { entro: false }]] });
    await alCodigo();
    await enviarCodigo();
    expect(screen.getByText("ML")).toBeTruthy();
    expect(screen.getByText("Número terminado en 5678")).toBeTruthy();
    expect(screen.getByText(/ya tiene una cuenta en Somara Gym/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(boton("No soy yo"));
    });
    expect(screen.getByRole("heading", { name: "Habla con recepción" })).toBeTruthy();
    fireEvent.click(boton("Volver al inicio"));
    expect(onSalir).toHaveBeenCalled();
  });

  it("si el paso venció, la salida es volver a escribir el número", async () => {
    api({
      verificar: [[200, { paso: "CONFIRMAR", nombre: "Mariana L.", pideAviso: false }]],
      confirmar: [no("Pasó demasiado tiempo. Vuelve a escribir tu número para recibir otro código.")],
    });
    await alCodigo();
    await enviarCodigo();
    await act(async () => {
      fireEvent.click(boton("Sí, soy yo"));
    });
    fireEvent.click(boton("Escribir mi número de nuevo"));
    expect(screen.getByRole("heading", { name: "Entra a tu cuenta" })).toBeTruthy();
  });
});
