import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// next/font solo existe dentro del compilador de Next; en las pruebas basta con una clase vacía.
vi.mock("next/font/google", () => ({ Figtree: () => ({ variable: "" }) }));
