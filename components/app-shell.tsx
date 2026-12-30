"use client";

import { Menu, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ConnectionGate } from "@/components/connection-gate";
import { Sidebar } from "@/components/sidebar";
import { Button } from "@/components/ui/button";

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="hidden w-72 shrink-0 border-r border-border bg-card md:block">
        <Sidebar />
      </aside>

      {open ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="メニューを閉じる"
            className="absolute inset-0 bg-foreground/40"
            onClick={() => setOpen(false)}
          />
          <aside className="relative h-full w-72 max-w-[85vw] bg-card shadow-xl">
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-3 right-2"
              onClick={() => setOpen(false)}
              aria-label="メニューを閉じる"
            >
              <X className="size-5" aria-hidden />
            </Button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-2 md:hidden">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen(true)}
            aria-label="メニューを開く"
          >
            <Menu className="size-5" aria-hidden />
          </Button>
          <span className="font-semibold tracking-tight">Minimuse</span>
        </header>
        <main className="min-h-0 flex-1 overflow-hidden">
          <ConnectionGate>{children}</ConnectionGate>
        </main>
      </div>
    </div>
  );
}
