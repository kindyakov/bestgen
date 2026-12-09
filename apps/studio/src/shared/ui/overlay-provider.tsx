import type { ReactNode } from "react";

export function OverlayProvider({ children }: { children: ReactNode }) {
  return (
    <div className="studio-overlay-root">
      {children}
      <div aria-hidden="true" className="studio-overlay-backdrop" />
    </div>
  );
}
