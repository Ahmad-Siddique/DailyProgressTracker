"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Portal, useOverlayBehavior } from "./overlay";

export type MenuItem = {
  label: React.ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  testId?: string;
};

type MenuPosition = {
  top: number;
  left: number;
  width: number;
};

export function Menu({
  label,
  trigger,
  items,
  buttonClassName,
  menuClassName,
}: {
  label: string;
  trigger: React.ReactNode;
  items: MenuItem[];
  buttonClassName?: string;
  menuClassName?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [position, setPosition] = React.useState<MenuPosition>({
    top: 0,
    left: 0,
    width: 144,
  });
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const firstItemRef = React.useRef<HTMLButtonElement>(null);
  const [menuNode, setMenuNode] = React.useState<HTMLDivElement | null>(null);
  const setMenuRef = React.useCallback((node: HTMLDivElement | null) => {
    menuRef.current = node;
    setMenuNode(node);
  }, []);

  useOverlayBehavior({
    active: open,
    onClose: () => setOpen(false),
    containerRef: menuRef,
    initialFocusRef: firstItemRef,
    lockScroll: false,
    inertBackground: false,
    handleBack: false,
  });

  React.useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const triggerRect = triggerRef.current?.getBoundingClientRect();
      const menuRect = menuRef.current?.getBoundingClientRect();
      if (!triggerRect) return;
      const width = Math.max(144, menuRect?.width ?? 144);
      const height = menuRect?.height ?? 0;
      const margin = 8;
      let top = triggerRect.bottom + 4;
      if (height > 0 && top + height > window.innerHeight - margin) {
        top = Math.max(margin, triggerRect.top - height - 4);
      }
      const left = Math.min(
        Math.max(margin, triggerRect.right - width),
        window.innerWidth - width - margin,
      );
      setPosition({ top, left, width });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, items.length, menuNode]);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open]);

  function select(item: MenuItem) {
    if (item.disabled) return;
    setOpen(false);
    item.onSelect();
  }

  function onMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        "[role='menuitem']:not([disabled])",
      ),
    );
    if (buttons.length === 0) return;
    const currentIndex = buttons.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const nextIndex =
      currentIndex === -1
        ? event.key === "ArrowDown"
          ? 0
          : buttons.length - 1
        : event.key === "ArrowDown"
          ? (currentIndex + 1) % buttons.length
          : (currentIndex - 1 + buttons.length) % buttons.length;
    buttons[nextIndex]?.focus();
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "db-tap inline-flex items-center justify-center rounded-md border border-border bg-background px-2 py-1 text-xs font-medium md:min-h-0 md:min-w-0",
          buttonClassName,
        )}
        onClick={() => setOpen((current) => !current)}
      >
        {trigger}
      </button>
      <Portal>
        {open ? (
          <div
            ref={setMenuRef}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            onKeyDown={onMenuKeyDown}
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              width: position.width,
            }}
            className={cn(
              "z-[90] max-h-[min(20rem,calc(100dvh-1rem))] overflow-y-auto overscroll-contain rounded-md border border-border bg-background p-1 shadow-lg outline-none",
              menuClassName,
            )}
          >
            {items.map((item, index) => (
              <button
                key={typeof item.label === "string" ? item.label : index}
                ref={index === 0 ? firstItemRef : undefined}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                data-testid={item.testId}
                className={cn(
                  "flex min-h-11 w-full items-center rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                  item.danger && "text-destructive",
                )}
                onClick={() => select(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
      </Portal>
    </>
  );
}
