"use client";

import { useEffect } from "react";
import type { ClientPlatform } from "@lluvia/contracts";
import { api } from "@/lib/api";

const DEVICE_KEY = "lluvia.device.id";

function describeBrowser(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Registers this browser once so it appears (and can be revoked) under Settings → Devices. */
export function useRegisterWebDevice(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let stored: string | null = null;
    try { stored = localStorage.getItem(DEVICE_KEY); } catch { return; }
    if (stored) return;

    const platform: ClientPlatform = window.matchMedia("(display-mode: standalone)").matches ? "pwa" : "web";
    api.devices
      .register({ platform, device_name: describeBrowser(), app_version: process.env.NEXT_PUBLIC_APP_VERSION ?? "0.1.0" })
      .then((d) => { try { localStorage.setItem(DEVICE_KEY, d.id); } catch {} })
      .catch(() => {});
  }, [enabled]);
}

export function currentDeviceId(): string | null {
  try { return localStorage.getItem(DEVICE_KEY); } catch { return null; }
}

export function forgetCurrentDevice() {
  try { localStorage.removeItem(DEVICE_KEY); } catch {}
}
