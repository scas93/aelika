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
// El texto es a propósito cualquiera: la pantalla decide por `tipoError`.
const no = (tipoError: string | undefined, status = 401, extra: object = {}, message = "Texto redactado de otra forma."): Respuesta => [
  status,
  { message, tipoError, ...extra },
];

const pantalla = (extra: Partial<React.ComponentProps<typeof Acceso>> = {}) =>
  render(<Acceso slug="somara" gimnasio="Somara Gym" ligaAviso="/aviso" onEntrar={onEntrar} onSalir={onSalir} {...extra} />);
const casilla = (n: number) => screen.getByLabelText(`Dígito ${n}`) as HTMLInputElement;
const valores = () => [1, 2, 3, 4, 5, 6].map((n) => casilla(n).value).join("");
const boton = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;

async function alCodigo(extra: Parameters<typeof pantalla>[0] = {}) {
  pantalla(extra);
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
    api({ verificar: [no("CODIGO_INCORRECTO")] });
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
    ["CODIGO_VENCIDO", "Tu código venció"],
    ["INTENTOS_AGOTADOS", "Agotaste tus intentos"],
  ])("%s → casillas bloqueadas y «Pedir otro código» al terminar la cuenta", async (tipo, titulo) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api({ verificar: [no(tipo)] });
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
    api({ "pedir-codigo": [no("DEMASIADAS_SOLICITUDES", 429)] });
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
    api({ "pedir-codigo": [no("ESPERA_REENVIO", 429, { reintentarEnSegundos: 42 })] });
    pantalla();
    fireEvent.change(screen.getByLabelText("Tu número de WhatsApp"), { target: { value: TEL } });
    fireEvent.click(boton("Enviar código por WhatsApp"));
    expect((await screen.findByRole("alert")).textContent).toContain("Espera un momento");
    expect(boton("Enviar código en 42 s").disabled).toBe(true);
  });

  it("un teléfono mal escrito se dice bajo el campo", async () => {
    api({ "pedir-codigo": [no("TELEFONO_INVALIDO", 400)] });
    pantalla();
    const campo = screen.getByLabelText("Tu número de WhatsApp");
    fireEvent.change(campo, { target: { value: "55" } });
    fireEvent.click(boton("Enviar código por WhatsApp"));
    await screen.findByRole("alert");
    expect(campo.getAttribute("aria-invalid")).toBe("true");
  });
});

describe("el tipo de error manda, no el texto", () => {
  it("con el texto de otro estado, se muestra el estado del tipo", async () => {
    api({ verificar: [no("CODIGO_VENCIDO", 401, {}, "Ese código no coincide. Revísalo o pide otro.")] });
    await alCodigo();
    await enviarCodigo();
    expect(screen.getByRole("alert").textContent).toContain("Tu código venció");
    expect(casilla(1).disabled).toBe(true);
  });

  it.each([
    ["sin tipo", undefined, 401],
    ["con un tipo desconocido", "ALGO_NUEVO", 401],
    ["con un 500", undefined, 500],
    ["con un 429 sin tipo", undefined, 429],
  ])("%s: aviso genérico y la pantalla sigue en pie", async (_, tipo, status) => {
    api({ verificar: [no(tipo, status, {}, "Internal server error: el código venció")] });
    await alCodigo();
    await enviarCodigo();
    const aviso = screen.getByRole("alert").textContent;
    expect(aviso).toContain("No pudimos continuar");
    expect(aviso).toContain("Algo salió mal. Intenta de nuevo en unos minutos.");
    expect(aviso).not.toContain("Internal");
    expect(casilla(1).disabled).toBe(false);
    expect(boton("Continuar").disabled).toBe(false);
  });

  it.each([
    ["NOMBRE_INVALIDO", "Nombre y apellido"],
    ["CORREO_INVALIDO", "Correo"],
  ])("registro: un %s del servidor va bajo su campo", async (tipo, etiqueta) => {
    api({ verificar: [[200, { paso: "REGISTRAR" }]], registro: [no(tipo, 400)] });
    await alCodigo();
    await enviarCodigo();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText("Nombre y apellido"), { target: { value: "Ricardo Flores" } });
    await act(async () => {
      fireEvent.click(boton("Crear cuenta"));
    });
    expect(screen.getByLabelText(etiqueta).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Texto redactado de otra forma.")).toBeTruthy();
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
    expect(screen.queryByRole("link", { name: "Llamar a recepción" })).toBeNull();
    fireEvent.click(boton("Volver al inicio"));
    expect(onSalir).toHaveBeenCalled();
  });

  it("con teléfono, dirección y horario, recepción los muestra y ofrece llamar", async () => {
    api({ verificar: [[200, { paso: "CONFIRMAR", nombre: "Mariana L.", pideAviso: false }]], confirmar: [[200, { entro: false }]] });
    const cerrado = { abierto: false, apertura: null, cierre: null };
    const horario = { lunes: { abierto: true, apertura: "06:00", cierre: "21:00" }, martes: cerrado, miercoles: cerrado, jueves: cerrado, viernes: cerrado, sabado: cerrado, domingo: cerrado };
    await alCodigo({ recepcion: { ubicacion: "Av. Uno 10", telefono: "5512345678", horario } });
    await enviarCodigo();
    await act(async () => {
      fireEvent.click(boton("No soy yo"));
    });
    expect(screen.getByText("Av. Uno 10")).toBeTruthy();
    expect(screen.getByText("Lunes, 06:00 a 21:00")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Llamar a recepción" }).getAttribute("href")).toBe("tel:+525512345678");
  });

  it("si el paso venció, la salida es volver a escribir el número", async () => {
    api({
      verificar: [[200, { paso: "CONFIRMAR", nombre: "Mariana L.", pideAviso: false }]],
      confirmar: [no("PASO_VENCIDO")],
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
