import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const confirmPayment = vi.fn();
vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PaymentElement: () => <div>formulario-stripe</div>,
  useStripe: () => ({ confirmPayment }),
  useElements: () => ({}),
}));
vi.mock("@/lib/stripe", () => ({ getStripe: () => null }));

const { Compra, ResultadoDePagoPantalla } = await import("./pagar");

const vista = (extra: object = {}) => ({
  paquete: { id: "p1", nombre: "8 clases", clases: 8, precio: "890.00", vigenciaDias: 30, esPrueba: false },
  metodos: { tarjeta: true, efectivo: true }, tarjetaNoDisponible: false, enCola: false, empiezaEl: null, ...extra,
});

function api(rutas: Record<string, { status?: number; cuerpo: unknown }>) {
  const enviados: { ruta: string; cuerpo: unknown }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada, init) => {
    const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
    if (init?.method === "POST") enviados.push({ ruta, cuerpo: JSON.parse(String(init.body)) });
    const r = rutas[ruta];
    return new Response(JSON.stringify(r?.cuerpo ?? {}), { status: r?.status ?? (r ? 200 : 404) });
  });
  return enviados;
}
const props = { slug: "somara", paqueteId: "p1", onAtras: vi.fn(), onPedirEfectivo: vi.fn(async () => undefined), onPagoEnviado: vi.fn(), onError: vi.fn() };

describe("Tu compra (etapa 5a)", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("con tarjeta y recepción, la tarjeta va elegida: un solo intento con el precio que se vio y su formulario", async () => {
    const enviados = api({
      "/yo/paquetes/p1/compra": { cuerpo: vista() },
      "/yo/pagos": { cuerpo: { id: "i1", estado: "PENDIENTE", clientSecret: "cs_x", paquete: "8 clases", total: "890.00", esPrueba: false } },
    });
    render(<Compra {...props} />);
    expect(await screen.findByText("Tu compra")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Pagar en recepción/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Pagar con tarjeta/ }).getAttribute("aria-checked")).toBe("true");
    expect(await screen.findByText("formulario-stripe")).toBeTruthy();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ ruta: "/yo/pagos", cuerpo: { paqueteId: "p1", precio: "890.00" } });
    expect(screen.getByRole("button", { name: /Pagar \$890/ })).toBeTruthy();
  });

  it("en recepción la solicitud no se crea hasta confirmarla, con el precio que se vio", async () => {
    api({
      "/yo/paquetes/p1/compra": { cuerpo: vista() },
      "/yo/pagos": { cuerpo: { id: "i1", estado: "PENDIENTE", clientSecret: "cs_x", paquete: "8 clases", total: "890.00", esPrueba: false } },
    });
    render(<Compra {...props} />);
    fireEvent.click(await screen.findByRole("radio", { name: /Pagar en recepción/ }));
    expect(props.onPedirEfectivo).not.toHaveBeenCalled();
    expect(screen.queryByText("formulario-stripe")).toBeNull();
    const pedir = screen.getByRole("button", { name: "Pedir para pagar en recepción" });
    fireEvent.click(pedir);
    fireEvent.click(pedir);
    expect(props.onPedirEfectivo).toHaveBeenCalledTimes(1);
    expect(props.onPedirEfectivo).toHaveBeenCalledWith(expect.any(String), "890.00");
  });

  const intento = { id: "i1", estado: "PENDIENTE", clientSecret: "cs_x", paquete: "8 clases", total: "890.00", esPrueba: false };
  const cancelado = { id: "i1", estado: "CANCELADO", paquete: "8 clases", total: "890.00", esPrueba: false, mensaje: null, compra: null };

  it("si la compra se abrió en otro lado, al volver se avisa y se puede cargar un pago nuevo", async () => {
    const enviados = api({
      "/yo/paquetes/p1/compra": { cuerpo: vista() },
      "/yo/pagos": { cuerpo: intento },
      "/yo/pagos/i1": { cuerpo: cancelado },
    });
    render(<Compra {...props} />);
    expect(await screen.findByText("formulario-stripe")).toBeTruthy();
    fireEvent.focus(window);
    expect(await screen.findByText("Este formulario ya no sirve")).toBeTruthy();
    expect(screen.queryByText("formulario-stripe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cargar el pago de nuevo" }));
    expect(await screen.findByText("formulario-stripe")).toBeTruthy();
    const llaves = enviados.map((e) => (e.cuerpo as { llave: string }).llave);
    expect(llaves).toHaveLength(2);
    expect(llaves[0]).not.toBe(llaves[1]);
  });

  it("pagar en un formulario viejo no se presenta como tarjeta rechazada", async () => {
    confirmPayment.mockResolvedValue({ error: { message: "PaymentIntent cancelado" } });
    api({ "/yo/paquetes/p1/compra": { cuerpo: vista() }, "/yo/pagos": { cuerpo: intento }, "/yo/pagos/i1": { cuerpo: cancelado } });
    render(<Compra {...props} />);
    await screen.findByText("formulario-stripe");
    fireEvent.click(screen.getByRole("button", { name: /Pagar \$890/ }));
    expect(await screen.findByText("Este formulario ya no sirve")).toBeTruthy();
    expect(screen.queryByText("No pudimos cobrar tu tarjeta")).toBeNull();
  });

  it("tarjeta rechazada: aviso arriba y el formulario sigue para probar otra", async () => {
    confirmPayment.mockResolvedValue({ error: { message: "Tu tarjeta fue rechazada." } });
    api({
      "/yo/paquetes/p1/compra": { cuerpo: vista() },
      "/yo/pagos": { cuerpo: intento },
      "/yo/pagos/i1": { cuerpo: { ...cancelado, estado: "PENDIENTE" } },
    });
    render(<Compra {...props} />);
    await screen.findByText("formulario-stripe");
    fireEvent.click(screen.getByRole("button", { name: /Pagar \$890/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Tu tarjeta fue rechazada. No se hizo ningún cargo.");
    expect(screen.getByText("formulario-stripe")).toBeTruthy();
  });

  it("la clase de prueba solo se paga con tarjeta: no hay opción de recepción", async () => {
    api({
      "/yo/paquetes/p1/compra": { cuerpo: vista({ metodos: { tarjeta: true, efectivo: false }, paquete: { id: "p1", nombre: "Clase de prueba", clases: 1, precio: "100.00", vigenciaDias: 7, esPrueba: true } }) },
      "/yo/pagos": { cuerpo: { id: "i1", estado: "PENDIENTE", clientSecret: "cs_x", paquete: "Clase de prueba", total: "100.00", esPrueba: true } },
    });
    render(<Compra {...props} />);
    expect(await screen.findByText("Este paquete se paga con tarjeta. No guardamos tu tarjeta.")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(await screen.findByText("formulario-stripe")).toBeTruthy();
  });

  it("una compra en cola dice que queda En cola y cuándo empieza", async () => {
    api({ "/yo/paquetes/p1/compra": { cuerpo: vista({ metodos: { tarjeta: false, efectivo: true }, enCola: true, empiezaEl: "2026-10-20" }) } });
    render(<Compra {...props} />);
    expect(await screen.findByText(/Tu compra queda En cola/)).toBeTruthy();
    expect(screen.getByText(/empieza el/)).toBeTruthy();
  });

  it("sin Stripe avisa «Pago con tarjeta no disponible por ahora»", async () => {
    api({ "/yo/paquetes/p1/compra": { cuerpo: vista({ metodos: { tarjeta: false, efectivo: true }, tarjetaNoDisponible: true }) } });
    render(<Compra {...props} />);
    expect(await screen.findByText("Pago con tarjeta no disponible por ahora.")).toBeTruthy();
    expect(screen.queryByText("formulario-stripe")).toBeNull();
  });

  it("la prueba ya usada no deja comprar y explica por qué", async () => {
    api({ "/yo/paquetes/p1/compra": { status: 409, cuerpo: { message: "Ya usaste tu clase de prueba.", code: "PRUEBA_YA_USADA" } } });
    render(<Compra {...props} />);
    expect(await screen.findByRole("heading", { name: "Ya usaste tu clase de prueba" })).toBeTruthy();
    expect(screen.getByText("Elige un paquete para seguir entrenando")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ver paquetes" })).toBeTruthy();
  });
});

describe("resultado del pago (etapa 5a)", () => {
  const pantalla = () => (
    <ResultadoDePagoPantalla slug="somara" intentoId="i1" onInicio={vi.fn()} onReservar={vi.fn()} onPaquetes={vi.fn()} />
  );
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("pago confirmado: «Pago recibido» y el paquete activo", async () => {
    api({ "/yo/pagos/i1": { cuerpo: { id: "i1", estado: "PAGADO", paquete: "8 clases", total: "890.00", esPrueba: false, mensaje: null, compra: { enCola: false, empiezaEl: null, venceEl: "2026-10-30", clases: 8 } } } });
    render(pantalla());
    expect(await screen.findByText("Pago recibido")).toBeTruthy();
    expect(screen.getByText("Tu paquete ya está activo.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reservar mi primera clase" })).toBeTruthy();
    // La tienda todavía no manda avisos: no los promete.
    expect(document.body.textContent).not.toMatch(/WhatsApp/i);
  });

  it("clase de prueba pagada: «Reservar mi clase»", async () => {
    api({ "/yo/pagos/i1": { cuerpo: { id: "i1", estado: "PAGADO", paquete: "Clase de prueba", total: "50.00", esPrueba: true, mensaje: null, compra: { enCola: false, empiezaEl: null, venceEl: "2026-10-30", clases: 1 } } } });
    render(pantalla());
    expect(await screen.findByRole("button", { name: "Reservar mi clase" })).toBeTruthy();
    expect(screen.getByText("Tu clase de prueba está lista para reservar.")).toBeTruthy();
  });

  it("pago confirmado pero en cola: dice En cola y la fecha de inicio", async () => {
    api({ "/yo/pagos/i1": { cuerpo: { id: "i1", estado: "PAGADO", paquete: "8 clases", total: "890.00", esPrueba: false, mensaje: null, compra: { enCola: true, empiezaEl: "2026-10-20", venceEl: null, clases: 8 } } } });
    render(pantalla());
    expect(await screen.findByText("Tu paquete queda En cola.")).toBeTruthy();
    expect(screen.getByText("Empieza")).toBeTruthy();
  });

  it("reembolsado solo: avisa el motivo y que se devolvió el dinero", async () => {
    api({ "/yo/pagos/i1": { cuerpo: { id: "i1", estado: "REEMBOLSADO", paquete: "8 clases", total: "890.00", esPrueba: false, mensaje: "La cola estaba llena. Te devolvimos tu pago.", compra: null } } });
    render(pantalla());
    expect(await screen.findByText("Te reembolsamos tu pago")).toBeTruthy();
    expect(screen.getByText("La cola estaba llena. Te devolvimos tu pago.")).toBeTruthy();
  });

  it("mientras Stripe no confirma muestra «Verificando tu pago»", async () => {
    api({ "/yo/pagos/i1": { cuerpo: { id: "i1", estado: "PENDIENTE", paquete: "8 clases", total: "890.00", esPrueba: false, mensaje: null, compra: null } } });
    render(pantalla());
    await waitFor(() => expect(screen.getByText("Verificando tu pago")).toBeTruthy());
  });
});
