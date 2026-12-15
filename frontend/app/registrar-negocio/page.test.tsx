import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { horarioInicial } from "@/lib/reglas-venta";
import RegisterPage from "./page";
import LoginPage from "../login/page";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const api = {
  register: vi.fn(),
  verificarCorreo: vi.fn(),
  reenviarCodigoVerificacion: vi.fn(),
  checkSlugAvailability: vi.fn(),
  crearNegocioAlta: vi.fn(),
  fetchAlta: vi.fn(),
  login: vi.fn(),
  fetchCurrentUser: vi.fn(),
  fetchMarca: vi.fn(),
  actualizarMarca: vi.fn(),
  subirLogo: vi.fn(),
  quitarLogo: vi.fn(),
  fetchVenta: vi.fn(),
  guardarVenta: vi.fn(),
  fetchCobro: vi.fn(),
  guardarCobro: vi.fn(),
  createTenantStripeAccount: vi.fn(),
  fetchTenantStripeStatus: vi.fn(),
  fetchAvisosAlta: vi.fn(),
  guardarAvisosAlta: vi.fn(),
  conectarTelegram: vi.fn(),
  deleteNotificacionCanal: vi.fn(),
  fetchPlanAlta: vi.fn(),
  elegirPlanAlta: vi.fn(),
  fetchRevisionAlta: vi.fn(),
  cambiarNombreAlta: vi.fn(),
  publicarTienda: vi.fn(),
  publicarDespues: vi.fn(),
  fetchTienda: vi.fn(),
};
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  register: (p: unknown) => api.register(p),
  verificarCorreo: (p: unknown) => api.verificarCorreo(p),
  reenviarCodigoVerificacion: (id: string) => api.reenviarCodigoVerificacion(id),
  checkSlugAvailability: (s: string) => api.checkSlugAvailability(s),
  crearNegocioAlta: (t: string, p: unknown) => api.crearNegocioAlta(t, p),
  fetchAlta: (t: string) => api.fetchAlta(t),
  login: (p: unknown) => api.login(p),
  fetchCurrentUser: (t: string) => api.fetchCurrentUser(t),
  fetchMarca: (t: string) => api.fetchMarca(t),
  actualizarMarca: (t: string, p: unknown) => api.actualizarMarca(t, p),
  subirLogo: (t: string, f: File) => api.subirLogo(t, f),
  quitarLogo: (t: string) => api.quitarLogo(t),
  fetchVenta: (t: string) => api.fetchVenta(t),
  guardarVenta: (t: string, p: unknown) => api.guardarVenta(t, p),
  fetchCobro: (t: string) => api.fetchCobro(t),
  guardarCobro: (t: string, p: unknown) => api.guardarCobro(t, p),
  createTenantStripeAccount: (t: string, d: string) => api.createTenantStripeAccount(t, d),
  fetchTenantStripeStatus: (t: string) => api.fetchTenantStripeStatus(t),
  fetchAvisosAlta: (t: string) => api.fetchAvisosAlta(t),
  guardarAvisosAlta: (t: string, p: unknown) => api.guardarAvisosAlta(t, p),
  conectarTelegram: (t: string) => api.conectarTelegram(t),
  deleteNotificacionCanal: (t: string, id: string) => api.deleteNotificacionCanal(t, id),
  fetchPlanAlta: (t: string) => api.fetchPlanAlta(t),
  elegirPlanAlta: (t: string, p: string) => api.elegirPlanAlta(t, p),
  fetchRevisionAlta: (t: string) => api.fetchRevisionAlta(t),
  cambiarNombreAlta: (t: string, n: string) => api.cambiarNombreAlta(t, n),
  publicarTienda: (t: string) => api.publicarTienda(t),
  publicarDespues: (t: string) => api.publicarDespues(t),
  fetchTienda: (t: string) => api.fetchTienda(t),
}));

const COBRO = { aceptaEfectivo: true, aceptaTarjeta: true, stripeCuenta: false, chargesEnabled: false, payoutsEnabled: false, stripeDisponible: true, pasoAlta: 6 };
const VENTA_VACIA = { horarioAtencion: null, anticipacionPickupMinutos: 0, diasMaxAgendarPickup: 0, configurado: false, pasoAlta: 5 };
const AVISOS = {
  aplica: true,
  algunCanal: false,
  correo: { activo: false, destino: "" },
  telegram: { activo: false, conectado: false, disponible: true, canalId: null as string | null },
  pasoAlta: 7,
};
const CONECTADO = { ...AVISOS, telegram: { activo: true, conectado: true, disponible: true, canalId: "c1" } };
const ENLACE = "https://t.me/aelika_bot?start=abc";
const escribir = (etiqueta: string | RegExp, valor: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
const boton = (nombre: string | RegExp) => screen.getByRole("button", { name: nombre }) as HTMLButtonElement;
const paso = (n: number) => screen.findByText(`Paso ${n} de 9`);
const SESION = { accessToken: "panel", user: { id: "u1", tenantId: "t1", email: "ana@b.mx", rol: "DUENO" } };

async function llenarCuenta() {
  await paso(1);
  escribir("Tu nombre", "Ana");
  escribir("Correo electrónico", "ana@b.mx");
  escribir("Contraseña", "contrasena-1");
  fireEvent.click(boton("Crear cuenta"));
}

async function enPaso3() {
  localStorage.setItem("aelika_alta", "token-alta");
  render(<RegisterPage />);
  await paso(3);
}

/** Deja pasar la espera de la revisión en vivo. */
const revisar = () => act(() => new Promise((r) => setTimeout(r, 450)));

beforeEach(() => {
  push.mockReset();
  Object.values(api).forEach((f) => f.mockReset());
  api.register.mockResolvedValue({ registroId: "r1", email: "ana@b.mx", reenviarEnSegundos: 60 });
  api.verificarCorreo.mockResolvedValue({ accessToken: "token-alta", alta: { paso: 3 } });
  api.fetchAlta.mockResolvedValue({ paso: 3 });
  api.checkSlugAvailability.mockResolvedValue({ available: true, motivo: null });
  api.crearNegocioAlta.mockResolvedValue(SESION);
  api.fetchVenta.mockResolvedValue(VENTA_VACIA);
  api.guardarVenta.mockResolvedValue({});
  api.fetchCobro.mockResolvedValue(COBRO);
  api.guardarCobro.mockResolvedValue({});
  api.fetchAvisosAlta.mockResolvedValue(AVISOS);
  api.guardarAvisosAlta.mockResolvedValue({});
  api.conectarTelegram.mockResolvedValue({ url: ENLACE, venceEnSegundos: 900 });
  api.deleteNotificacionCanal.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("recorrido del alta", () => {
  it("avanza 1 → 2 → 3 y entra al panel con su negocio", async () => {
    render(<RegisterPage />);
    await llenarCuenta();
    await paso(2);
    expect(api.register).toHaveBeenCalledWith({ nombreDueno: "Ana", email: "ana@b.mx", password: "contrasena-1" });
    escribir("Código de 6 dígitos", "123456");
    fireEvent.click(boton("Verificar correo"));
    await paso(3);

    escribir("Nombre del negocio", "Boutique Luna");
    expect((screen.getByLabelText("Tu liga") as HTMLInputElement).value).toBe("boutique-luna");
    await revisar();
    expect(screen.getByText("Disponible")).toBeTruthy();
    expect(screen.getByText("Tu liga no se puede cambiar después.")).toBeTruthy();
    fireEvent.click(boton("Continuar"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(api.crearNegocioAlta).toHaveBeenCalledWith("token-alta", { nombreNegocio: "Boutique Luna", slug: "boutique-luna", giroNegocio: "RETAIL" });
    expect(localStorage.getItem("aelika_alta")).toBeNull();
    expect(localStorage.getItem("aelika_session")).toContain("panel");
  });

  it("desde el paso 2 se cambia el correo sin perder lo escrito; sin cambios no pide otro código", async () => {
    render(<RegisterPage />);
    await llenarCuenta();
    await paso(2);
    fireEvent.click(boton("Cambiar correo"));
    await paso(1);
    expect((screen.getByLabelText("Correo electrónico") as HTMLInputElement).value).toBe("ana@b.mx");
    fireEvent.click(boton("Crear cuenta"));
    await paso(2);
    expect(api.register).toHaveBeenCalledTimes(1);
    fireEvent.click(boton("Cambiar correo"));
    await paso(1);
    escribir("Correo electrónico", "otra@b.mx");
    fireEvent.click(boton("Crear cuenta"));
    await waitFor(() => expect(api.register).toHaveBeenCalledTimes(2));
  });

  it("al regresar: con alta a medias va al paso 3; con código pendiente, al 2", async () => {
    await enPaso3();
    expect(api.fetchAlta).toHaveBeenCalledWith("token-alta");
    cleanup();
    localStorage.clear();
    sessionStorage.setItem("aelika_alta_pendiente", JSON.stringify({ registroId: "r9", email: "p@b.mx" }));
    render(<RegisterPage />);
    await paso(2);
    expect(screen.getAllByText("p@b.mx").length).toBeGreaterThan(0);
  });
});

describe("la liga y el giro", () => {
  it.each([
    ["EN_USO", "Ya está en uso. Prueba con otro nombre."],
    ["RESERVADO", "Ese nombre está reservado. Prueba con otro."],
  ])("%s: lo dice y no deja continuar", async (motivo, texto) => {
    api.checkSlugAvailability.mockResolvedValue({ available: false, motivo });
    await enPaso3();
    escribir("Nombre del negocio", "Luna");
    await revisar();
    expect(screen.getByText(texto)).toBeTruthy();
    fireEvent.click(boton("Continuar"));
    expect(api.crearNegocioAlta).not.toHaveBeenCalled();
  });

  it("formato inválido: se avisa sin consultar", async () => {
    await enPaso3();
    escribir("Nombre del negocio", "Luna");
    escribir("Tu liga", "a!");
    expect(screen.getByText("Usa de 3 a 60 letras minúsculas, números y guiones.")).toBeTruthy();
    fireEvent.click(boton("Continuar"));
    expect(api.crearNegocioAlta).not.toHaveBeenCalled();
  });

  it("solo Retail se puede elegir; los demás dicen «Próximamente»", async () => {
    await enPaso3();
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => [r.disabled, r.checked])).toEqual([[false, true], [true, false], [true, false], [true, false]]);
    expect(screen.getAllByText("Próximamente")).toHaveLength(3);
  });

  it("si otra persona gana la liga, conserva lo escrito y pide otra", async () => {
    api.crearNegocioAlta.mockRejectedValue(new ApiError("Ya está en uso. Prueba con otro nombre.", 409, "SLUG_OCUPADO"));
    await enPaso3();
    escribir("Nombre del negocio", "Luna Nueva");
    await revisar();
    fireEvent.click(boton("Continuar"));
    await screen.findByText("Ya está en uso. Prueba con otro nombre.");
    expect((screen.getByLabelText("Nombre del negocio") as HTMLInputElement).value).toBe("Luna Nueva");
    expect(push).not.toHaveBeenCalled();
  });
});

describe("estados de error", () => {
  it("errores de campo al presionar «Crear cuenta», sin llamar al servidor, y se quitan al corregir", async () => {
    render(<RegisterPage />);
    await paso(1);
    escribir("Tu nombre", "Ana");
    escribir("Correo electrónico", "ana@b");
    escribir("Contraseña", "abc12");
    fireEvent.click(boton("Crear cuenta"));
    expect(screen.getByText("Escribe tu correo completo, por ejemplo nombre@correo.com.")).toBeTruthy();
    expect(screen.getByText("Usa al menos 8 caracteres. Te faltan 3.")).toBeTruthy();
    expect(api.register).not.toHaveBeenCalled();
    escribir("Contraseña", "contrasena-1");
    expect(screen.queryByText(/Te faltan/)).toBeNull();
  });

  it("sin red: mensaje, Reintentar y lo escrito intacto", async () => {
    api.register.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<RegisterPage />);
    await llenarCuenta();
    expect((await screen.findByRole("alert")).textContent).toContain("Parece que no hay conexión. Lo que escribiste sigue aquí.");
    expect(screen.getByText("No se guardó tu último cambio")).toBeTruthy();
    expect((screen.getByLabelText("Correo electrónico") as HTMLInputElement).value).toBe("ana@b.mx");
    fireEvent.click(boton("Reintentar"));
    await paso(2);
  });

  it("límite de intentos: muestra el mensaje del servidor, sin Reintentar", async () => {
    api.register.mockRejectedValue(new ApiError("Hiciste varios intentos seguidos. Vuelve a probar en 12 minutos.", 429, "DEMASIADOS_INTENTOS"));
    render(<RegisterPage />);
    await llenarCuenta();
    expect((await screen.findByRole("alert")).textContent).toContain("12 minutos");
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });
});

describe("inicio de sesión", () => {
  async function entrar() {
    render(<LoginPage />);
    escribir("Correo", "ana@b.mx");
    escribir("Contraseña", "contrasena-1");
    fireEvent.click(boton("Iniciar sesión"));
  }

  it("una cuenta existente va directo al panel", async () => {
    api.login.mockResolvedValue(SESION);
    api.fetchCurrentUser.mockResolvedValue({ tenant: { tipoStorefront: "RETAIL_B2C" } });
    await entrar();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(localStorage.getItem("aelika_alta")).toBeNull();
  });

  it("con el alta sin terminar regresa al recorrido, sin sesión de panel", async () => {
    api.login.mockResolvedValue({ accessToken: "token-alta", alta: { paso: 3 } });
    await entrar();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/registrar-negocio"));
    expect(localStorage.getItem("aelika_alta")).toBe("token-alta");
    expect(localStorage.getItem("aelika_session")).toBeNull();
  });
});

describe("paso 4: tu marca", () => {
  const MARCA = { nombre: "Panadería La Espiga", slug: "la-espiga", tipoStorefront: "RETAIL_B2C", logoUrl: null, colorMarca: "TINTA", pasoAlta: 4 };
  const archivo = (nombre = "logo.png", tipo = "image/png", bytes = 10) => new File([new Uint8Array(bytes)], nombre, { type: tipo });
  const elegir = (file: File) => fireEvent.change(screen.getByLabelText("Archivo del logo"), { target: { files: [file] } });
  const vistas = () => screen.getAllByTestId("vista-previa");

  async function enPaso4(marca: Record<string, unknown> = {}) {
    localStorage.setItem("aelika_session", JSON.stringify({ ...SESION, pasoAlta: 4 }));
    api.fetchMarca.mockResolvedValue({ ...MARCA, ...marca });
    render(<RegisterPage />);
    await paso(4);
    await screen.findByRole("radio", { name: "Tinta" });
  }

  it("después de crear el negocio sigue el paso 4, no el panel", async () => {
    api.crearNegocioAlta.mockResolvedValue({ ...SESION, pasoAlta: 4 });
    api.fetchMarca.mockResolvedValue(MARCA);
    await enPaso3();
    escribir("Nombre del negocio", "La Espiga");
    fireEvent.click(screen.getByRole("radio", { name: /Retail/ }));
    await revisar();
    fireEvent.click(boton("Continuar"));
    await paso(4);
    expect(push).not.toHaveBeenCalled();
  });

  it("sin subir ni elegir nada se puede continuar: Tinta, iniciales y al paso 5", async () => {
    api.actualizarMarca.mockResolvedValue({ ...MARCA, pasoAlta: null });
    await enPaso4();
    expect((screen.getByRole("radio", { name: "Tinta" }) as HTMLInputElement).checked).toBe(true);
    expect(vistas()[0].getAttribute("data-marca")).toBe("TINTA");
    expect(vistas()[0].textContent).toContain("LE");
    fireEvent.click(boton("Continuar"));
    await paso(5);
    expect(push).not.toHaveBeenCalled();
    expect(api.actualizarMarca).toHaveBeenCalledWith("panel", { colorMarca: "TINTA", terminarPasoAlta: true });
    expect(JSON.parse(localStorage.getItem("aelika_session")!).pasoAlta).toBe(5);
  });

  it("elegir color cambia la vista previa; al regresar se ve lo guardado", async () => {
    await enPaso4({ colorMarca: "ROSA", logoUrl: "https://img.test/l.png" });
    expect((screen.getByRole("radio", { name: "Rosa" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByAltText("Logo actual")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Violeta" }));
    for (const v of vistas()) expect(v.getAttribute("data-marca")).toBe("VIOLETA");
  });

  it("formato o tamaño no permitido: mensaje claro, sin subir nada", async () => {
    await enPaso4();
    for (const file of [archivo("logo.svg", "image/svg+xml"), archivo("grande.png", "image/png", 5 * 1024 * 1024 + 1)]) {
      elegir(file);
      expect(screen.getByRole("alert").textContent).toContain("PNG o JPG de hasta 5 MB");
    }
    expect(api.subirLogo).not.toHaveBeenCalled();
  });

  it("falla de red al subir: Reintentar manda el mismo archivo y conserva el color elegido", async () => {
    api.subirLogo.mockRejectedValueOnce(new TypeError("sin red")).mockResolvedValue({ ...MARCA, logoUrl: "https://img.test/l.png" });
    await enPaso4();
    fireEvent.click(screen.getByRole("radio", { name: "Azul" }));
    const file = archivo();
    elegir(file);
    await screen.findByText(/No pudimos subir tu logo/);
    fireEvent.click(boton("Reintentar"));
    await screen.findByAltText("Logo actual");
    expect(api.subirLogo).toHaveBeenLastCalledWith("panel", file);
    expect((screen.getByRole("radio", { name: "Azul" }) as HTMLInputElement).checked).toBe(true);
  });

  it("mientras sube no avanza y lo dice; el archivo que rechaza el servidor no ofrece reintentar", async () => {
    let rechazar!: (e: unknown) => void;
    api.subirLogo.mockReturnValue(new Promise((_, r) => (rechazar = r)));
    await enPaso4();
    elegir(archivo());
    expect(boton("Subiendo...").disabled).toBe(true);
    fireEvent.click(boton("Continuar"));
    expect(api.actualizarMarca).not.toHaveBeenCalled();
    screen.getByText("Espera a que termine de subir tu logo.");
    await act(async () => rechazar(new ApiError("Ese archivo no es una imagen válida.", 400)));
    screen.getByText("Ese archivo no es una imagen válida.");
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("«Salir» cierra la sesión; al volver a entrar regresa al paso 4", async () => {
    await enPaso4();
    fireEvent.click(boton("Salir"));
    expect(localStorage.getItem("aelika_session")).toBeNull();
    expect(push).toHaveBeenCalledWith("/login");

    cleanup();
    push.mockReset();
    api.login.mockResolvedValue({ ...SESION, pasoAlta: 4 });
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "ana@b.mx" } });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "contrasena-1" } });
    fireEvent.click(boton("Iniciar sesión"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/registrar-negocio"));
  });
});

describe("paso 5: cómo vendes", () => {
  const dia = (nombre: string) => within(screen.getByRole("group", { name: nombre }));
  const interruptor = (nombre: string) => screen.getByRole("switch", { name: nombre }) as HTMLInputElement;
  const lista = (etiqueta: string) => screen.getByLabelText(etiqueta) as HTMLSelectElement;
  const textos = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent);
  const continuar = () => fireEvent.click(boton("Continuar"));
  const enviado = () => api.guardarVenta.mock.calls[0][1];

  async function enPaso5(venta: Record<string, unknown> = {}) {
    localStorage.setItem("aelika_session", JSON.stringify({ ...SESION, pasoAlta: 5 }));
    api.fetchVenta.mockResolvedValue({ ...VENTA_VACIA, ...venta });
    render(<RegisterPage />);
    await paso(5);
    await screen.findByRole("switch", { name: "Lunes" });
  }

  it("propone los valores iniciales, los guarda y pasa al paso 6", async () => {
    await enPaso5();
    expect(interruptor("Sábado").checked).toBe(true);
    expect(interruptor("Domingo").checked).toBe(false);
    expect(dia("Lunes").getByLabelText("Abre")).toHaveProperty("value", "09:00");
    expect(lista("Anticipación mínima").value).toBe("1440");
    expect(textos(lista("Anticipación mínima"))).toEqual(["2 horas", "4 horas", "1 día", "2 días"]);
    expect(textos(lista("Hasta cuánto en el futuro pueden pedir"))).toEqual(["7 días", "15 días", "30 días"]);
    screen.getByText("Desde 7 días, porque pides 1 día de anticipación.");
    screen.getByText("Incluido");
    continuar();
    await paso(6);
    expect(push).not.toHaveBeenCalled();
    expect(enviado()).toMatchObject({ anticipacionPickupMinutos: 1440, diasMaxAgendarPickup: 7 });
    expect(enviado().horarioAtencion.domingo.abierto).toBe(false);
    expect(JSON.parse(localStorage.getItem("aelika_session")!).pasoAlta).toBe(6);
  });

  it("apagar la anticipación guarda 0 y quita la nota", async () => {
    await enPaso5();
    fireEvent.click(interruptor("Anticipación por pedido"));
    expect(screen.queryByLabelText("Anticipación mínima")).toBeNull();
    expect(screen.queryByText(/porque pides/)).toBeNull();
    continuar();
    await waitFor(() => expect(api.guardarVenta).toHaveBeenCalled());
    expect(enviado().anticipacionPickupMinutos).toBe(0);
  });

  it("cierre antes de la apertura: error en ese día y no avanza hasta corregirlo", async () => {
    await enPaso5();
    fireEvent.change(dia("Jueves").getByLabelText("Abre"), { target: { value: "18:00" } });
    fireEvent.change(dia("Jueves").getByLabelText("Cierra"), { target: { value: "09:00" } });
    expect(screen.queryByText(/El cierre debe ser/)).toBeNull();
    continuar();
    expect(dia("Jueves").getByRole("alert").textContent).toBe("El cierre debe ser después de la apertura. Elige una hora posterior a las 18:00.");
    expect(api.guardarVenta).not.toHaveBeenCalled();
    fireEvent.change(dia("Jueves").getByLabelText("Cierra"), { target: { value: "20:00" } });
    continuar();
    await waitFor(() => expect(api.guardarVenta).toHaveBeenCalled());
  });

  it("ningún día abierto: «Abre al menos un día»", async () => {
    await enPaso5();
    for (const nombre of ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]) fireEvent.click(interruptor(nombre));
    continuar();
    screen.getByText("Abre al menos un día");
    expect(api.guardarVenta).not.toHaveBeenCalled();
  });

  it("copiar el lunes solo cambia los demás días abiertos", async () => {
    await enPaso5();
    fireEvent.change(dia("Lunes").getByLabelText("Abre"), { target: { value: "11:00" } });
    fireEvent.click(boton("Copiar el lunes a los demás días abiertos"));
    expect(dia("Sábado").getByLabelText("Abre")).toHaveProperty("value", "11:00");
    expect(interruptor("Domingo").checked).toBe(false);
  });

  it("al regresar se ve lo guardado", async () => {
    const horarioAtencion = { ...horarioInicial(), lunes: { abierto: true, apertura: "07:30", cierre: "14:00" } };
    await enPaso5({ configurado: true, horarioAtencion, anticipacionPickupMinutos: 240, diasMaxAgendarPickup: 30 });
    expect(dia("Lunes").getByLabelText("Abre")).toHaveProperty("value", "07:30");
    expect(lista("Anticipación mínima").value).toBe("240");
    expect(lista("Hasta cuánto en el futuro pueden pedir").value).toBe("30");
  });

  it("falla de red al guardar: Reintentar manda lo mismo", async () => {
    api.guardarVenta.mockRejectedValueOnce(new TypeError("sin red")).mockResolvedValue({});
    await enPaso5();
    fireEvent.change(lista("Hasta cuánto en el futuro pueden pedir"), { target: { value: "15" } });
    continuar();
    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
    await paso(6);
    expect(api.guardarVenta.mock.calls[1][1]).toEqual(api.guardarVenta.mock.calls[0][1]);
    expect(enviado().diasMaxAgendarPickup).toBe(15);
  });

  it("«Atrás» va al paso 4 y al volver conserva lo elegido sin guardar", async () => {
    api.fetchMarca.mockResolvedValue({ nombre: "La Espiga", slug: "la-espiga", tipoStorefront: "RETAIL_B2C", logoUrl: null, colorMarca: "ROSA", pasoAlta: 5 });
    api.actualizarMarca.mockResolvedValue({});
    await enPaso5();
    fireEvent.click(interruptor("Domingo"));
    fireEvent.click(boton("Atrás"));
    await paso(4);
    await screen.findByRole("radio", { name: "Rosa" });
    continuar();
    await paso(5);
    await screen.findByRole("switch", { name: "Lunes" });
    expect(interruptor("Domingo").checked).toBe(true);
  });
});

describe("paso 6: cómo cobras", () => {
  const casilla = (nombre: string) => screen.getByRole("checkbox", { name: nombre }) as HTMLInputElement;
  const efectivo = () => casilla("Pago al recoger");
  const tarjeta = () => casilla("Pago en línea con Stripe");
  const continuar = () => fireEvent.click(boton("Continuar"));
  const sesion = () => JSON.parse(localStorage.getItem("aelika_session")!);
  const assign = vi.fn();

  function ubicacion(search = "") {
    vi.stubGlobal("location", { ...window.location, pathname: "/registrar-negocio", search, assign });
  }
  async function enPaso6(cobro: Record<string, unknown> = {}) {
    localStorage.setItem("aelika_session", JSON.stringify({ ...SESION, pasoAlta: 6 }));
    api.fetchCobro.mockResolvedValue({ ...COBRO, ...cobro });
    render(<RegisterPage />);
    await paso(6);
    await screen.findByRole("checkbox", { name: "Pago al recoger" });
  }
  beforeEach(() => {
    assign.mockReset();
    ubicacion();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("solo efectivo: efectivo marcado, tarjeta no, y entra al panel", async () => {
    await enPaso6();
    expect(efectivo().checked).toBe(true);
    expect(tarjeta().checked).toBe(false);
    screen.getByText("Sin conectar");
    screen.getByText("Puedes publicar solo con pago al recoger");
    continuar();
    await paso(7);
    expect(push).not.toHaveBeenCalled();
    expect(api.guardarCobro.mock.calls[0][1]).toEqual({ aceptaEfectivo: true, aceptaTarjeta: false });
    expect(sesion().pasoAlta).toBe(7);
    expect(api.fetchTenantStripeStatus).not.toHaveBeenCalled();
  });

  it("sin ningún método activo no avanza (tarjeta sin conectar no cuenta)", async () => {
    await enPaso6();
    fireEvent.click(efectivo());
    fireEvent.click(tarjeta());
    continuar();
    screen.getByText("Deja al menos un método de pago");
    expect(api.guardarCobro).not.toHaveBeenCalled();
  });

  it("«Conectar Stripe» conserva lo elegido y sale en la misma pestaña", async () => {
    api.createTenantStripeAccount.mockResolvedValue({ url: "https://connect.stripe.test/x" });
    await enPaso6();
    fireEvent.click(efectivo());
    fireEvent.click(boton("Conectar Stripe"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://connect.stripe.test/x"));
    expect(api.createTenantStripeAccount).toHaveBeenCalledWith("panel", "alta");
    boton("Abriendo Stripe...");
    // Al regresar (página nueva) se ve lo elegido.
    cleanup();
    ubicacion("?stripe=volvio");
    api.fetchTenantStripeStatus.mockResolvedValue({ estado: "con_cuenta", chargesEnabled: false, payoutsEnabled: false, configurado: true });
    await enPaso6({ stripeCuenta: true });
    expect(efectivo().checked).toBe(false);
    expect(tarjeta().checked).toBe(true);
    await screen.findByText("Pendiente");
    screen.getByText(/todavía necesita datos tuyos/);
    boton("Continuar en Stripe");
    continuar();
    screen.getByText("Deja al menos un método de pago");
  });

  it("conectado: deja seguir solo con tarjeta", async () => {
    ubicacion("?stripe=volvio");
    api.fetchTenantStripeStatus.mockResolvedValue({ estado: "con_cuenta", chargesEnabled: true, payoutsEnabled: true, configurado: true });
    await enPaso6({ stripeCuenta: true });
    await screen.findByText("Conectado");
    expect(screen.queryByRole("button", { name: /Stripe/ })).toBeNull();
    fireEvent.click(efectivo());
    continuar();
    await waitFor(() => expect(api.guardarCobro).toHaveBeenCalledWith("panel", { aceptaEfectivo: false, aceptaTarjeta: true }));
  });

  it("enlace vencido y fallo al consultar: se puede reintentar", async () => {
    ubicacion("?stripe=expirado");
    api.fetchTenantStripeStatus.mockRejectedValueOnce(new ApiError("Stripe no responde", 503)).mockResolvedValue({ estado: "con_cuenta", chargesEnabled: false, configurado: true });
    await enPaso6({ stripeCuenta: true });
    await screen.findByText("No pudimos confirmar tu conexión con Stripe");
    fireEvent.click(boton("Reintentar"));
    await screen.findByText("El enlace de Stripe venció");
    boton("Intentar de nuevo");
  });

  it("sin Stripe en el entorno: aviso amable y se sigue con efectivo", async () => {
    await enPaso6({ stripeDisponible: false });
    screen.getByText("El pago en línea no está disponible por ahora");
    expect(screen.queryByRole("button", { name: "Conectar Stripe" })).toBeNull();
    continuar();
    await paso(7);
  });

  it("«Atrás» regresa al paso 5", async () => {
    api.fetchVenta.mockResolvedValue({ ...VENTA_VACIA, pasoAlta: 6 });
    await enPaso6();
    fireEvent.click(boton("Atrás"));
    await paso(5);
    expect(sesion().pasoAlta).toBe(6);
  });
});

describe("paso 7: cómo te enteras", () => {
  const continuar = () => fireEvent.click(boton("Continuar"));
  const casilla = (nombre: string) => screen.getByRole("checkbox", { name: nombre }) as HTMLInputElement;
  const correo = () => casilla("Avisarme por correo");
  const telegram = () => casilla("Avisarme por Telegram");
  const campoCorreo = () => screen.getByLabelText("Correo para avisos") as HTMLInputElement;

  async function enPaso7(datos: Record<string, unknown> = {}) {
    localStorage.setItem("aelika_session", JSON.stringify({ ...SESION, pasoAlta: 7 }));
    api.fetchAvisosAlta.mockResolvedValue({ ...AVISOS, ...datos });
    render(<RegisterPage />);
    await paso(7);
    await screen.findByRole("checkbox", { name: "Avisarme por correo" });
  }
  afterEach(() => vi.useRealTimers());

  it("correo encendido con el de la cuenta, Telegram apagado; con Continuar guarda y sigue al paso 8", async () => {
    await enPaso7();
    expect(correo().checked).toBe(true);
    expect(campoCorreo().value).toBe("ana@b.mx");
    expect(telegram().checked).toBe(false);
    screen.getByText("Sin conectar");
    screen.getByText("Puedes publicar solo con aviso por correo");
    expect(api.conectarTelegram).not.toHaveBeenCalled();
    continuar();
    await waitFor(() => expect(api.fetchPlanAlta).toHaveBeenCalled());
    expect(api.guardarAvisosAlta.mock.calls[0][1]).toEqual({ correo: true, correoDestino: "ana@b.mx", telegram: false });
    expect(JSON.parse(localStorage.getItem("aelika_session")!).pasoAlta).toBe(8);
  });

  it("correo mal escrito o ningún canal: error claro y no avanza", async () => {
    await enPaso7();
    escribir("Correo para avisos", "ana@b");
    continuar();
    screen.getByText("Escribe un correo válido, por ejemplo nombre@correo.com.");
    fireEvent.click(correo());
    continuar();
    screen.getByText("Elige al menos un aviso");
    // Marcar Telegram sin conectarlo no cuenta.
    fireEvent.click(telegram());
    await screen.findByLabelText("Enlace de conexión");
    continuar();
    screen.getByText("Elige al menos un aviso");
    expect(api.guardarAvisosAlta).not.toHaveBeenCalled();
  });

  it("Telegram marcado sin conectar: avisa y deja seguir con el correo", async () => {
    await enPaso7();
    fireEvent.click(boton("Conectar Telegram"));
    await screen.findByLabelText("Enlace de conexión");
    screen.getByText(/Telegram todavía no está conectado/);
    expect(screen.getByRole("link", { name: "Abrir Telegram" }).getAttribute("href")).toBe(ENLACE);
    continuar();
    await waitFor(() => expect(api.fetchPlanAlta).toHaveBeenCalled());
  });

  it("pasa a «Conectado» solo, sin recargar, y se puede desconectar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await enPaso7();
    fireEvent.click(telegram());
    await screen.findByLabelText("Enlace de conexión");
    api.fetchAvisosAlta.mockResolvedValue(CONECTADO);
    await act(() => vi.advanceTimersByTimeAsync(3100));
    await screen.findByText("Conectado");
    screen.getByText("Listo. Los avisos te llegarán a tu Telegram.");
    expect(screen.queryByLabelText("Enlace de conexión")).toBeNull();
    // Conectado, el correo ya se puede apagar.
    fireEvent.click(correo());
    api.fetchAvisosAlta.mockResolvedValue(AVISOS);
    fireEvent.click(boton("Desconectar"));
    await screen.findByText("Sin conectar");
    expect(api.deleteNotificacionCanal).toHaveBeenCalledWith("panel", "c1");
    continuar();
    screen.getByText("Elige al menos un aviso");
  });

  it("copiar el enlace avisa; si vence, se genera otro", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await enPaso7();
    fireEvent.click(telegram());
    await screen.findByLabelText("Enlace de conexión");
    fireEvent.click(boton("Copiar enlace"));
    await screen.findByText("Enlace copiado");
    expect(writeText).toHaveBeenCalledWith(ENLACE);
    await act(() => vi.advanceTimersByTimeAsync(901_000));
    screen.getByText("El enlace de Telegram venció");
    fireEvent.click(boton("Generar otro enlace"));
    await screen.findByLabelText("Enlace de conexión");
    expect(api.conectarTelegram).toHaveBeenCalledTimes(2);
  });

  it("si no se puede crear el enlace, se reintenta", async () => {
    api.conectarTelegram.mockRejectedValueOnce(new ApiError("x", 500));
    await enPaso7();
    fireEvent.click(telegram());
    await screen.findByText("No pudimos crear el enlace de Telegram");
    fireEvent.click(boton("Reintentar"));
    await screen.findByLabelText("Enlace de conexión");
  });

  it("sin bot en el entorno: mensaje amable y se sigue con el correo", async () => {
    await enPaso7({ telegram: { ...AVISOS.telegram, disponible: false } });
    screen.getByText("Telegram no está disponible por ahora");
    expect(screen.queryByRole("button", { name: "Conectar Telegram" })).toBeNull();
    continuar();
    await waitFor(() => expect(api.fetchPlanAlta).toHaveBeenCalled());
  });

  it("sin red al guardar: Reintentar con lo elegido intacto, también al salir y volver", async () => {
    api.guardarAvisosAlta.mockRejectedValueOnce(new TypeError("red")).mockResolvedValue({});
    await enPaso7();
    escribir("Correo para avisos", "cocina@b.mx");
    continuar();
    await screen.findByText("No pudimos guardar tu avance");
    cleanup();
    await enPaso7();
    expect(campoCorreo().value).toBe("cocina@b.mx");
    continuar();
    await waitFor(() => expect(api.fetchPlanAlta).toHaveBeenCalled());
  });

  it("canal de correo apagado: no queda marcado y lo explica", async () => {
    // Sin usar enPaso7: aquí la casilla de correo no existe.
    localStorage.setItem("aelika_session", JSON.stringify({ ...SESION, pasoAlta: 7 }));
    api.fetchAvisosAlta.mockResolvedValue({ ...AVISOS, correo: { activo: false, destino: "x@y.mx", bloqueado: true } });
    render(<RegisterPage />);
    await screen.findByText("El aviso por correo no se puede encender aquí");
    expect(screen.queryByRole("checkbox", { name: "Avisarme por correo" })).toBeNull();
    continuar();
    screen.getByText("Elige al menos un aviso");
    expect(api.guardarAvisosAlta).not.toHaveBeenCalled();
  });

  it("al volver con Telegram ya conectado, se ve «Conectado»; «Atrás» va al paso 6", async () => {
    await enPaso7(CONECTADO);
    expect(telegram().checked).toBe(true);
    screen.getByText("Conectado");
    api.fetchCobro.mockResolvedValue({ ...COBRO, pasoAlta: 7 });
    fireEvent.click(boton("Atrás"));
    await paso(6);
  });
});

const PLAN = {
  planes: [{ id: "p1", nombre: "Básico", precioMensual: "299" }, { id: "p2", nombre: "Plus", precioMensual: "499" }],
  planId: "p1",
  prueba: { dias: 15, termina: "2026-12-29T18:00:00.000Z" },
  pasoAlta: 8,
};
const REVISION = {
  email: "x@y.mx",
  negocio: { nombre: "Panadería La Espiga", giro: "RETAIL" },
  url: "https://pide.aelika.com/la-espiga",
  marca: { color: "TINTA", logoUrl: null },
  venta: { horarioAtencion: horarioInicial(), anticipacionPickupMinutos: 1440, diasMaxAgendarPickup: 7 },
  cobro: { efectivo: true, tarjeta: false, tarjetaPendiente: false },
  avisos: { correo: "x@y.mx", telegram: false, telegramConectado: false },
  plan: { nombre: "Básico", precioMensual: "299" },
  prueba: PLAN.prueba,
  faltan: [] as { paso: number; titulo: string }[],
  estadoTienda: "BORRADOR",
  pasoAlta: 9,
};

describe("pasos 8 a 10: plan, revisar y publicar", () => {
  beforeEach(() => {
    api.fetchPlanAlta.mockResolvedValue(PLAN);
    api.elegirPlanAlta.mockResolvedValue({ ...PLAN, pasoAlta: 9 });
    api.fetchRevisionAlta.mockResolvedValue(REVISION);
    api.fetchTienda.mockResolvedValue({ aplica: true, estadoTienda: "PUBLICADA", url: "https://pide.aelika.com/la-espiga", slug: "la-espiga", tieneProductos: false, pasoAlta: null });
    api.publicarTienda.mockResolvedValue({});
    api.publicarDespues.mockResolvedValue({});
  });

  const entrar = async (paso: number, titulo: string) => {
    localStorage.setItem("aelika_session", JSON.stringify({ ...SESION, pasoAlta: paso }));
    render(<RegisterPage />);
    await screen.findByRole("heading", { name: titulo });
  };
  const pulsar = (nombre: string) => fireEvent.click(screen.getByRole("button", { name: nombre }));

  it("paso 8: planes reales, fecha y cobro cero; guarda el elegido y conserva la elección al reintentar", async () => {
    await entrar(8, "Empieza tu prueba gratis");
    screen.getByText("29 de diciembre de 2026");
    screen.getByText("$0.00");
    fireEvent.click(screen.getByRole("radio", { name: /Plus/ }));
    api.elegirPlanAlta.mockRejectedValueOnce(new TypeError("sin red"));
    pulsar("Continuar");
    await screen.findByRole("button", { name: "Reintentar" });
    expect((screen.getByRole("radio", { name: /Plus/ }) as HTMLInputElement).checked).toBe(true);
    pulsar("Reintentar");
    await screen.findByRole("heading", { name: "Revisa y publica" });
    expect(api.elegirPlanAlta).toHaveBeenLastCalledWith(SESION.accessToken, "p2");
  });

  it("paso 8 sin prueba: no promete ninguna", async () => {
    api.fetchPlanAlta.mockResolvedValue({ ...PLAN, planes: [PLAN.planes[0]], prueba: null });
    await entrar(8, "Elige tu plan");
    expect(screen.queryByText(/prueba/i)).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(1);
  });

  it("paso 9: resumen con datos reales y «Cambiar» regresa al 9 desde cada bloque", async () => {
    api.fetchMarca.mockResolvedValue({ nombre: "La Espiga", slug: "la-espiga", tipoStorefront: "RETAIL_B2C", logoUrl: null, colorMarca: "TINTA", pasoAlta: 9 });
    api.fetchVenta.mockResolvedValue({ horarioAtencion: horarioInicial(), anticipacionPickupMinutos: 1440, diasMaxAgendarPickup: 7, configurado: true, pasoAlta: 9 });
    api.fetchCobro.mockResolvedValue({ aceptaEfectivo: true, aceptaTarjeta: true, stripeCuenta: false, chargesEnabled: false, payoutsEnabled: false, stripeDisponible: true, pasoAlta: 9 });
    api.fetchAvisosAlta.mockResolvedValue({
      aplica: true,
      algunCanal: true,
      correo: { activo: false, destino: "x@y.mx", bloqueado: false },
      telegram: { activo: true, conectado: true, disponible: true, canalId: "c", bloqueado: false },
      pasoAlta: 9,
    });
    await entrar(9, "Revisa y publica");
    for (const texto of ["Panadería La Espiga · Retail", "pide.aelika.com/la-espiga", "Pedidos con 1 día de anticipación y hasta 7 días adelante", "Lunes a sábado, 09:00 a 18:00", "Domingo cerrado", "Pago al recoger", "Prueba de 15 días"])
      screen.getByText(texto);
    screen.getByText("x@y.mx · Telegram sin conectar");

    const bloques: [string, string][] = [
      ["negocio", "Cambia tu negocio"],
      ["marca", "Dale tu estilo a la tienda"],
      ["cómo vendes", "Elige cómo vendes"],
      ["horario", "Elige cómo vendes"],
      ["cómo cobras", "Elige cómo te pagan"],
      ["avisos", "¿Cómo te avisamos?"],
      ["plan", "Empieza tu prueba gratis"],
    ];
    for (const [bloque, titulo] of bloques) {
      pulsar(`Cambiar ${bloque}`);
      await screen.findByRole("heading", { name: titulo });
      await screen.findByRole("button", { name: "Atrás" });
      // Con «Atrás» se vuelve al 9 sin guardar.
      pulsar("Atrás");
      await screen.findByRole("heading", { name: "Revisa y publica" });
    }

    // Guardando también regresa al 9.
    api.guardarAvisosAlta.mockResolvedValue({});
    pulsar("Cambiar avisos");
    await screen.findByRole("checkbox", { name: "Avisarme por Telegram" });
    // Muestra lo guardado: el correo apagado no se vuelve a encender solo.
    expect((screen.getByRole("checkbox", { name: "Avisarme por correo" }) as HTMLInputElement).checked).toBe(false);
    pulsar("Continuar");
    await screen.findByRole("heading", { name: "Revisa y publica" });
  });

  it("publicar: confirma, «Todavía no» cierra, un doble clic publica una vez y llega al paso 10", async () => {
    await entrar(9, "Revisa y publica");
    pulsar("Publicar tienda");
    screen.getByRole("dialog", { name: "¿Publicar tu tienda?" });
    pulsar("Todavía no");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.publicarTienda).not.toHaveBeenCalled();
    pulsar("Publicar tienda");
    const boton = screen.getByRole("button", { name: "Publicar" });
    fireEvent.click(boton);
    fireEvent.click(boton);
    await screen.findByRole("heading", { name: "Tu tienda está lista" });
    expect(api.publicarTienda).toHaveBeenCalledTimes(1);
    await screen.findByText("Todavía no tienes productos");
    expect((screen.getByLabelText("Tu liga") as HTMLInputElement).value).toBe("pide.aelika.com/la-espiga");
    screen.getByRole("button", { name: "Descargar QR" });
    expect(JSON.parse(localStorage.getItem("aelika_session")!).pasoAlta).toBeUndefined();
    pulsar("Agregar producto");
    expect(push).toHaveBeenCalledWith("/dashboard/catalogo");
    window.history.replaceState(null, "", "/");
  });

  it("si falta un paso, no publica y dice cuál con enlace", async () => {
    api.fetchRevisionAlta.mockResolvedValue({ ...REVISION, faltan: [{ paso: 6, titulo: "Cómo cobras" }] });
    api.fetchCobro.mockResolvedValue({ aceptaEfectivo: false, aceptaTarjeta: false, stripeCuenta: false, chargesEnabled: false, payoutsEnabled: false, stripeDisponible: true, pasoAlta: 9 });
    await entrar(9, "Revisa y publica");
    pulsar("Publicar tienda");
    screen.getByText("Todavía no puedes publicar");
    expect(screen.queryByRole("dialog")).toBeNull();
    pulsar("Paso 6: Cómo cobras");
    await screen.findByRole("heading", { name: "Elige cómo te pagan" });
  });

  it("error al publicar: se puede reintentar; «Publicar después» deja el borrador y entra al panel", async () => {
    api.publicarTienda.mockRejectedValueOnce(new TypeError("sin red"));
    await entrar(9, "Revisa y publica");
    pulsar("Publicar tienda");
    pulsar("Publicar");
    await screen.findByText("No pudimos publicar tu tienda");
    screen.getByRole("button", { name: "Reintentar" });
    pulsar("Publicar después e ir a mi panel");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(api.publicarDespues).toHaveBeenCalled();
  });
});
