import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import LogoGimnasio from "./logo-gimnasio";

afterEach(cleanup);

describe("logo de la tienda del gimnasio", () => {
  it("sin logo, las mismas iniciales de siempre", () => {
    const { container } = render(<LogoGimnasio nombre="Somara Method" logoUrl={null} />);
    expect(container.textContent).toBe("SM");
    expect(screen.queryByTestId("logo-gimnasio")).toBeNull();
  });

  it("con logo lo muestra completo, con el fondo elegido", () => {
    render(<LogoGimnasio nombre="Somara Method" logoUrl="https://x/logo.png" fondo="OSCURO" />);
    const img = screen.getByTestId("logo-gimnasio");
    expect(img.className).toContain("object-contain");
    expect(img.className).toContain("bg-[#0b0b14]");
  });

  it("si la imagen no carga vuelve a las iniciales", () => {
    const { container } = render(<LogoGimnasio nombre="Somara Method" logoUrl="https://x/no-esta.png" />);
    fireEvent.error(screen.getByTestId("logo-gimnasio"));
    expect(container.textContent).toBe("SM");
  });
});
