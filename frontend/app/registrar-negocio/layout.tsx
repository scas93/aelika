import type { ReactNode } from "react";
import { Figtree } from "next/font/google";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });

export default function AltaLayout({ children }: { children: ReactNode }) {
  return <div className={`${figtree.variable} flex flex-1 flex-col`}>{children}</div>;
}
