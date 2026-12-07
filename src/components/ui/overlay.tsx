"use client";

import * as React from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

let lockCount = 0;
let savedScrollY = 0;
let savedBodyStyle: {
  overflow: string;
  position: string;
  top: string;
  left: string;
  right: string;
  width: string;
} | null = null;

let inertCount = 0;
let inertElement: (HTMLElement & { inert: boolean }) | null = null;

let overlaySequence = 0;

function lockBodyScroll() {
  if (lockCount++ !== 0) return;
  savedScrollY = window.scrollY;
  savedBodyStyle = {
    overflow: document.body.style.overflow,
    position: document.body.style.position,
    top: document.body.style.top,
    left: document.body.style.left,
    right: document.body.style.right,
    width: document.body.style.width,
  };
  document.body.style.position = "fixed";
  document.body.style.top = `-${savedScrollY}px`;
  document.body.style.left = "0";
  document.body.style.right = "0";
  document.body.style.width = "100%";
  document.body.style.overflow = "hidden";
}

function unlockBodyScroll() {
  if (lockCount === 0) return;
  lockCount -= 1;
  if (lockCount > 0 || !savedBodyStyle) return;
  document.body.style.overflow = savedBodyStyle.overflow;
  document.body.style.position = savedBodyStyle.position;
  document.body.style.top = savedBodyStyle.top;
  document.body.style.left = savedBodyStyle.left;
  document.body.style.right = savedBodyStyle.right;
  document.body.style.width = savedBodyStyle.width;
  savedBodyStyle = null;
  window.scrollTo(0, savedScrollY);
}

function setBackgroundInert(next: boolean) {
  if (next) {
    if (inertCount++ !== 0) return;
    const element = document.getElementById("app-shell");
    if (!element) return;
    inertElement = element as HTMLElement & { inert: boolean };
    inertElement.inert = true;
    return;
  }

  if (inertCount === 0) return;
  inertCount -= 1;
  if (inertCount === 0 && inertElement) {
    inertElement.inert = false;
    inertElement = null;
  }
}

function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      element.getClientRects().length > 0 &&
      element.getAttribute("aria-hidden") !== "true",
  );
}

export function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

type OverlayBehavior = {
  active: boolean;
  onClose: () => void;
  containerRef: React.RefObject<HTMLElement | null>;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  lockScroll?: boolean;
  inertBackground?: boolean;
  handleBack?: boolean;
};

/**
 * Shared modal behaviour: focus trap, focus return, Escape, optional scroll lock,
 * background inertness and Android back handling.
 */
export function useOverlayBehavior({
  active,
  onClose,
  containerRef,
  initialFocusRef,
  lockScroll = true,
  inertBackground = true,
  handleBack = true,
}: OverlayBehavior) {
  const onCloseRef = React.useRef(onClose);
  const activeRef = React.useRef(active);
  onCloseRef.current = onClose;
  activeRef.current = active;

  React.useEffect(() => {
    if (!active) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    if (lockScroll) lockBodyScroll();
    if (inertBackground) setBackgroundInert(true);

    const marker = handleBack ? `dayboard-overlay-${++overlaySequence}` : null;
    if (marker) {
      const state =
        window.history.state && typeof window.history.state === "object"
          ? window.history.state
          : {};
      window.history.pushState({ ...state, __dayboardOverlay: marker }, "");
    }

    const onPopState = () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      onCloseRef.current();
    };
    if (marker) window.addEventListener("popstate", onPopState);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = containerRef.current;
      if (!root) return;
      const focusable = focusableElements(root);
      if (focusable.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (!first || !last) return;
      if (!root.contains(current)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    const focusTarget = () => {
      const target = initialFocusRef?.current ?? containerRef.current;
      target?.focus({ preventScroll: true });
    };
    const focusTimer = window.setTimeout(focusTarget, 0);
    // Portals can mount one frame after the parent effect. Retry once so the
    // dialog/menu receives focus after its DOM exists.
    const focusRetry = window.setTimeout(focusTarget, 80);

    return () => {
      window.clearTimeout(focusTimer);
      window.clearTimeout(focusRetry);
      document.removeEventListener("keydown", onKeyDown);
      if (marker) {
        window.removeEventListener("popstate", onPopState);
        const state = window.history.state;
        if (state && state.__dayboardOverlay === marker) {
          window.history.back();
        }
      }
      activeRef.current = false;
      if (inertBackground) setBackgroundInert(false);
      if (lockScroll) unlockBodyScroll();
      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [
    active,
    containerRef,
    handleBack,
    inertBackground,
    initialFocusRef,
    lockScroll,
  ]);
}
