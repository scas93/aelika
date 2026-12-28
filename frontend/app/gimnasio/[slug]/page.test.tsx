import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

let vista = "";
vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "somara" }),
  usePathname: () => "/somara",
  useSearchParams: () => new URLSearchParams(vista ? `v=${vista}` : ""),
}));
const { default: TiendaGimnasio } = await import("./page");

const info = { nombre: "Gym Uno", logoUrl: null, colorMarca: null, ubicacion: null, horasCancelacion: 6, accesoDisponible: true, tarjetaDisponible: false, hayPaquetesSoloTarjeta: false };
const clase = {
  id: "c1", disciplina: "TRX", instructor: "Diego", fecha: "2026-09-30", hora: "18:00", horaFin: "18:50",
  duracionMinutos: 50, disponibles: 3, estado: "PROXIMA",
};
const horario = { hoy: "2026-09-30", hasta: "2026-10-07", clases: [clase] };
const socio = {
  nombre: "Mariana López", hoy: "2026-09-30", horasCancelacion: 6, paquete: null, enCola: null,
  tuvoPaquete: false, puedeReservar: false, estadoPaquete: "SIN_PAQUETE", reservaHasta: null,
  reservaciones: [
    { id: "r1", claseId: "x", disciplina: "Yoga", instructor: "Ana", fecha: "2026-10-01", hora: "09:00",
      estado: "CLASE_CANCELADA", inicio: "2026-10-01T15:00:00Z", cambioDeHorario: false, canceladaPorElGimnasio: false, puedeCancelar: false,
      marcada: false, devolveria: false, porVenir: false },
    { id: "r2", claseId: "y", disciplina: "Box", instructor: "Luis", fecha: "2026-10-02", hora: "20:00",
      estado: "ACTIVA", inicio: "2026-10-03T02:00:00Z", cambioDeHorario: true, canceladaPorElGimnasio: false, puedeCancelar: true,
      marcada: false, devolveria: false, porVenir: true },
  ],
};

function api(opciones: { conSesion?: boolean; info?: object } = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
    const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
    const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status });
    if (ruta === "") return json({ ...info, ...opciones.info });
    if (ruta === "/yo") return opciones.conSesion ? json(socio) : json({ message: "Tu sesión terminó." }, 401);
    if (ruta === "/horario" || ruta === "/yo/horario") return json(horario);
    if (ruta === "/paquetes" || ruta === "/yo/paquetes")
      return json([{ id: "p1", nombre: "8 clases", clases: 8, precio: "890.00", precioPorClase: "111.25", masElegido: true, vigenciaDias: 30, esPrueba: false, efectivo: true, tarjeta: false }]);
    return json({}, 404);
  });
}

describe("tienda del gimnasio", () => {
  beforeEach(() => {
    vista = "";
    window.scrollTo = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("el visitante ve el menú y «Entrar», sin «Cerrar sesión»", async () => {
    api();
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Entrena con nosotros")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cerrar sesión" })).toBeNull();
  });

  it("sin forma de mandar el código no se ofrece entrar", async () => {
    api({ info: { accesoDisponible: false } });
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Para reservar, pregunta en recepción.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Entrar" })).toBeNull();
  });

  it("el horario cubre 8 días y el visitante elige un paquete y «Continuar» lo manda a entrar con él", async () => {
    vista = "horario";
    api();
    render(<TiendaGimnasio />);
    const dias = within(await screen.findByRole("group", { name: "Día" })).getAllByRole("button");
    expect(dias).toHaveLength(8);
    cleanup();
    vista = "paquetes";
    const empujar = vi.spyOn(window.history, "pushState");
    render(<TiendaGimnasio />);
    // «Más elegido» llega marcado.
    const opcion = await screen.findByRole("radio", { name: /8 clases · \$890\.00/ });
    expect(opcion.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("heading", { name: "Elige tu paquete" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(empujar).toHaveBeenLastCalledWith(null, "", "/somara?v=entrar&p=p1");
  });

  it("el socio ve lo que el gimnasio canceló o movió, que no tiene paquete y «Cerrar sesión»", async () => {
    api({ conSesion: true });
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Hola, Mariana")).toBeTruthy();
    const avisos = screen.getAllByRole("status").map((n) => n.textContent);
    expect(avisos.join(" ")).toContain("canceló la clase de Yoga");
    expect(avisos.join(" ")).toContain("Te devolvimos la clase");
    expect(avisos.join(" ")).toContain("movió la clase de Box");
    expect(screen.getByText(/necesitas un paquete vigente\./)).toBeTruthy();
    // «Cerrar sesión» vive en «Mi cuenta», detrás del avatar.
    expect(screen.queryByRole("button", { name: "Cerrar sesión" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mi cuenta" }));
    expect(screen.getByRole("button", { name: "Mi cuenta" }).textContent).toBe("ML");
  });

  it("«Mi cuenta» tiene el nombre y «Cerrar sesión», que llama a cerrar la sesión", async () => {
    vista = "cuenta";
    const espia = api({ conSesion: true });
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Mariana López")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(espia.mock.calls.some(([ruta]) => String(ruta).endsWith("/acceso/cerrar"))).toBe(true);
  });

  it("las horas de cancelación salen de Ajustes y al cancelar se pide confirmar", async () => {
    vista = "reservaciones";
    api({ conSesion: true });
    render(<TiendaGimnasio />);
    expect(await screen.findByText(/con 6 horas o más/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar clase" }));
    expect(screen.getByRole("dialog").textContent).toContain("no se te devuelve la clase");
  });

  it("el visitante toca una clase y ve su detalle con «Elegir paquete» y «Entrar»", async () => {
    vista = "horario";
    api();
    const empujar = vi.spyOn(window.history, "pushState");
    const { rerender } = render(<TiendaGimnasio />);
    fireEvent.click(await screen.findByRole("button", { name: /TRX/ }));
    expect(empujar).toHaveBeenLastCalledWith(null, "", "/somara?v=clase");
    vista = "clase";
    rerender(<TiendaGimnasio />);
    expect(await screen.findByRole("button", { name: "Ya soy socio · Entrar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Elegir paquete" })).toBeTruthy();
    expect(screen.getByText(/con 6 horas o más/)).toBeTruthy();
  });

  it("los paquetes marcan «Más elegido» y el precio por clase", async () => {
    vista = "paquetes";
    api();
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Más elegido")).toBeTruthy();
    expect(screen.getByText("$111.25 por clase · Pago en recepción")).toBeTruthy();
  });

  it("un socio de recepción no puede decir «Sí, soy yo» sin aceptar el aviso; quien ya lo aceptó no ve la casilla", async () => {
    for (const pideAviso of [true, false]) {
      vista = "entrar";
      const espia = api();
      const normal = espia.getMockImplementation()!;
      espia.mockImplementation(async (entrada, init) => {
        const ruta = String(entrada);
        if (ruta.endsWith("/pedir-codigo")) return new Response(JSON.stringify({ ok: true, reenviarEnSegundos: 60 }));
        if (ruta.endsWith("/verificar")) return new Response(JSON.stringify({ paso: "CONFIRMAR", nombre: "Ana P.", pideAviso }));
        return normal(entrada, init);
      });
      render(<TiendaGimnasio />);
      fireEvent.change(await screen.findByLabelText("Tu número de WhatsApp"), { target: { value: "5512345678" } });
      fireEvent.click(screen.getByRole("button", { name: "Enviar código por WhatsApp" }));
      expect(await screen.findByText(/\+52 55 1234 5678/)).toBeTruthy();
      // Dentro del acceso el encabezado no repite «Entrar».
      expect(screen.queryByRole("button", { name: "Entrar" })).toBeNull();
      expect(screen.getByRole("button", { name: "Reenviar código en 60 s" })).toBeTruthy();
      fireEvent.change(screen.getByLabelText("Dígito 1"), { target: { value: "123456" } });
      fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
      const si = (await screen.findByRole("button", { name: "Sí, soy yo" })) as HTMLButtonElement;
      expect(si.disabled).toBe(pideAviso);
      expect(screen.queryByRole("checkbox") !== null).toBe(pideAviso);
      if (pideAviso) {
        fireEvent.click(screen.getByRole("checkbox"));
        expect(si.disabled).toBe(false);
      }
      cleanup();
      vi.restoreAllMocks();
    }
  });
});

describe("inicio: subtítulo y etiquetas de disciplinas", () => {
  beforeEach(() => {
    vista = "";
    window.scrollTo = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const conDisciplinas = (nombres: string[], cancelada?: string) =>
    vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
      const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
      const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status });
      if (ruta === "") return json(info);
      if (ruta === "/yo") return json({ message: "Sin sesión" }, 401);
      if (ruta === "/horario") {
        const clases = nombres.map((n, i) => ({ ...clase, id: `c${i}`, disciplina: n }));
        if (cancelada) clases.push({ ...clase, id: "x", disciplina: cancelada, estado: "CANCELADA" });
        return json({ ...horario, clases });
      }
      return json([]);
    });

  const etiquetas = () => within(screen.getByRole("list", { name: "Disciplinas" })).getAllByRole("listitem").map((li) => li.textContent);

  it("cambia la frase por el subtítulo y pone cada disciplina una vez, sin las canceladas", async () => {
    conDisciplinas(["TRX", "Box", "TRX"], "Yoga");
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Reserva tu lugar en clase, compra tu paquete y administra tus reservaciones desde aquí.")).toBeTruthy();
    expect(etiquetas()).toEqual(["TRX", "Box"]);
  });

  it("enseña hasta 6 y el resto como «+N más»", async () => {
    conDisciplinas(["A", "B", "C", "D", "E", "F", "G", "H"]);
    render(<TiendaGimnasio />);
    await screen.findByText("Entrena con nosotros");
    expect(etiquetas()).toEqual(["A", "B", "C", "D", "E", "F", "+2 más"]);
  });

  it("sin disciplinas no hay lista, y sin datos de contacto no hay tarjeta", async () => {
    conDisciplinas([]);
    render(<TiendaGimnasio />);
    await screen.findByText("Entrena con nosotros");
    expect(screen.queryByRole("list", { name: "Disciplinas" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Contacto" })).toBeNull();
  });
});

describe("base visual: inicio, horario y paquetes", () => {
  const base = { id: "p", clases: 8, precio: "890.00", precioPorClase: null, masElegido: false, vigenciaDias: 30, esPrueba: false, efectivo: true, tarjeta: false };
  const prueba = { ...base, id: "t", nombre: "Clase de prueba", clases: 1, precio: "50.00", esPrueba: true, efectivo: false, tarjeta: true };
  const con = (paquetes: object[], datos: object = {}) =>
    vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
      const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
      const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status });
      if (ruta === "") return json({ ...info, ...datos });
      if (ruta === "/yo") return json({}, 401);
      if (ruta === "/paquetes") return json(paquetes);
      return json(horario);
    });
  beforeEach(() => {
    vista = "";
    window.scrollTo = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("con clase de prueba, el inicio ofrece «Probar una clase» con su precio y lleva a paquetes", async () => {
    con([prueba, { ...base, nombre: "8 clases" }]);
    const empujar = vi.spyOn(window.history, "pushState");
    render(<TiendaGimnasio />);
    fireEvent.click(await screen.findByRole("button", { name: "Probar una clase · $50.00" }));
    expect(empujar).toHaveBeenLastCalledWith(null, "", "/somara?v=paquetes");
    expect(screen.getByText("Desde $890.00. Cada paquete dura 30 días")).toBeTruthy();
  });

  it("sin clase de prueba no hay botón ni se promete", async () => {
    con([{ ...base, nombre: "8 clases" }]);
    render(<TiendaGimnasio />);
    expect(await screen.findByRole("list", { name: "Disciplinas" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Probar una clase/ })).toBeNull();
  });

  it("el horario del visitante avisa y ofrece «Elegir paquete»", async () => {
    vista = "horario";
    con([]);
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Para reservar necesitas un paquete")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Elegir paquete" })).toBeTruthy();
  });

  it.each([
    ["solo efectivo", [base], "Pago en recepción"],
    ["solo tarjeta", [{ ...base, efectivo: false, tarjeta: true }], "Pago con tarjeta"],
    ["ambos", [{ ...base, tarjeta: true }], "Tarjeta o recepción"],
  ])("cada paquete dice cómo se paga: %s", async (_caso, paquetes, texto) => {
    vista = "paquetes";
    con(paquetes.map((p) => ({ ...p, nombre: "8 clases" })));
    render(<TiendaGimnasio />);
    expect((await screen.findByRole("radio")).textContent).toContain(texto);
  });

  it("la prueba lleva «Solo tarjeta» y «Todos duran 30 días» solo sale si todos coinciden", async () => {
    vista = "paquetes";
    con([prueba, { ...base, nombre: "8 clases" }]);
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Solo tarjeta")).toBeTruthy();
    expect(screen.getByText("Todos duran 30 días")).toBeTruthy();
    cleanup();
    vi.restoreAllMocks();
    con([prueba, { ...base, nombre: "8 clases", vigenciaDias: 60 }]);
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Cada paquete tiene su vigencia")).toBeTruthy();
    expect(screen.queryByText(/Todos duran/)).toBeNull();
  });

  const socio = {
    nombre: "Ana Ruiz", hoy: "2026-10-01", estadoPaquete: "SIN_PAQUETE", reservaHasta: null, horasCancelacion: 6, paquete: null,
    enCola: null, tuvoPaquete: false, solicitud: null, tarjetaDisponible: true, pruebaYaUsada: false, pagoReembolsado: null,
    puedeReservar: false, reservaciones: [],
  };
  it.each([
    ["solo efectivo", { efectivo: true, tarjeta: false }, "Elígelo aquí y págalo en recepción", /tarjeta/i],
    ["solo tarjeta", { efectivo: false, tarjeta: true }, "Elígelo y págalo aquí con tarjeta", /recepción|efectivo/i],
    ["ambos", { efectivo: true, tarjeta: true }, "Elígelo y págalo aquí o en recepción", null],
    ["efectivo y prueba que puede comprar", { efectivo: true, tarjeta: false }, "Elígelo y págalo aquí o en recepción", null, true],
  ])("al socio sin paquete se le manda a comprar según lo aceptado: %s", async (_caso, formas, texto, prohibido, conPrueba?: boolean) => {
    const paquetes = [{ ...base, ...formas, nombre: "8 clases" }, ...(conPrueba ? [prueba] : [])];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
      const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
      const json = (c: unknown) => new Response(JSON.stringify(c), { status: 200 });
      if (ruta === "") return json(info);
      if (ruta === "/yo") return json(socio);
      if (ruta === "/yo/paquetes") return json(paquetes);
      return json(horario);
    });
    render(<TiendaGimnasio />);
    expect(await screen.findByText(`Para reservar necesitas un paquete vigente. ${texto}.`)).toBeTruthy();
    expect(screen.getByText(texto)).toBeTruthy();
    if (prohibido) expect(document.querySelector("main")?.textContent).not.toMatch(prohibido);
  });

  it.each([null, "AZUL", "VIOLETA", "ROSA", "TINTA"])("color %s: la tienda lo marca y el botón principal no lo usa", async (color) => {
    con([prueba], { colorMarca: color });
    const { container } = render(<TiendaGimnasio />);
    const boton = await screen.findByRole("button", { name: /Probar una clase/ });
    expect(container.querySelector(".gym")?.getAttribute("data-marca")).toBe(color ?? "TINTA");
    expect(boton.className).toContain("gym-btn--primario");
    expect(boton.className).not.toContain("marca");
  });
});

describe("pedir un paquete (etapa 4b)", () => {
  const paquete = { id: "p1", nombre: "8 clases", clases: 8, precio: "890.00", precioPorClase: "111.25", masElegido: false, vigenciaDias: 30, esPrueba: false, efectivo: true, tarjeta: false };
  const pedida = {
    id: "s1", paqueteId: "p1", paquete: "8 clases", precio: "890.00", clases: 8, vigenciaDias: 30,
    pidioEl: "2026-09-30", pagarAntesDel: "2026-10-02",
  };
  const con = (solicitud: object | null) => {
    const enviados: { ruta: string; cuerpo: unknown }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada, init) => {
      const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
      const json = (c: unknown) => new Response(JSON.stringify(c));
      if (init?.method === "POST") {
        enviados.push({ ruta, cuerpo: JSON.parse(String(init.body)) });
        return json(pedida);
      }
      if (ruta === "") return json(info);
      if (ruta === "/yo") return json({ ...socio, reservaciones: [], solicitud });
      if (ruta === "/paquetes" || ruta === "/yo/paquetes") return json([paquete]);
      return json(horario);
    });
    return enviados;
  };
  beforeEach(() => {
    vista = "";
    window.scrollTo = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("también con solo efectivo, «Continuar» lleva a «Tu compra» sin crear nada", async () => {
    vista = "paquetes";
    const enviados = con(null);
    const empujar = vi.spyOn(window.history, "pushState");
    render(<TiendaGimnasio />);
    const continuar = (await screen.findByRole("button", { name: "Continuar" })) as HTMLButtonElement;
    expect(continuar.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /8 clases/ }));
    fireEvent.click(continuar);
    expect(empujar).toHaveBeenLastCalledWith(null, "", "/somara?v=compra&p=p1");
    expect(enviados).toHaveLength(0);
  });

  it("con una pendiente no se ofrece pedir otra: solo cambiar o cancelar, y cancelar pide confirmar", async () => {
    vista = "paquetes";
    const enviados = con({ ...pedida, estado: "PENDIENTE" });
    render(<TiendaGimnasio />);
    expect(await screen.findByRole("heading", { name: "Ya tienes una solicitud" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continuar" })).toBeNull();
    expect(screen.getByRole("button", { name: "Cambiar paquete" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar solicitud" }));
    expect(screen.getByRole("dialog").textContent).toContain("No se hizo ningún cobro");
    expect(enviados).toHaveLength(0);
  });

  it("el inicio muestra la pendiente y la caducada con «Pedir de nuevo»", async () => {
    con({ ...pedida, estado: "PENDIENTE" });
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Pendiente de pago")).toBeTruthy();
    expect(screen.getAllByText(/a más tardar el 2 de octubre de 2026/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/antes del/)).toBeNull();
    expect(screen.queryByText("Todavía no tienes paquete")).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    con({ ...pedida, estado: "CADUCADA" });
    render(<TiendaGimnasio />);
    expect(await screen.findByText("Tu solicitud caducó")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pedir de nuevo" })).toBeTruthy();
  });
});

describe("elegir paquete antes de entrar", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("al terminar de entrar aterriza en la compra con el paquete que eligió", async () => {
    vista = "entrar&p=p1";
    let entro = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
      const ruta = String(entrada).replace("/api-portal/public/gimnasio/somara", "");
      const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status });
      if (ruta === "") return json(info);
      if (ruta === "/yo") return entro ? json(socio) : json({ message: "Tu sesión terminó." }, 401);
      if (ruta === "/acceso/pedir-codigo") return json({ ok: true, reenviarEnSegundos: 60 });
      if (ruta === "/acceso/verificar") {
        entro = true;
        return json({ paso: "LISTO" });
      }
      if (ruta.endsWith("/paquetes")) return json([]);
      return json(horario);
    });
    const empujar = vi.spyOn(window.history, "pushState");
    render(<TiendaGimnasio />);
    fireEvent.change(await screen.findByLabelText("Tu número de WhatsApp"), { target: { value: "5512345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar código por WhatsApp" }));
    fireEvent.change(await screen.findByLabelText("Dígito 1"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await vi.waitFor(() => expect(empujar).toHaveBeenLastCalledWith(null, "", "/somara?v=compra&p=p1"));
  });
});
