"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { IconButton } from "@/components/ui";
import type { ThemePref } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";

const NEXT: Record<ThemePref, ThemePref> = { dark: "light", light: "system", system: "dark" };
const LABEL: Record<ThemePref, string> = { dark: "sombre", light: "clair", system: "de l'appareil" };

/** Change de thème d'un toucher : sombre, clair, puis celui de l'appareil. */
export function ThemeButton() {
  const { pref, setPref } = useTheme();
  const icon = pref === "dark" ? Moon : pref === "light" ? Sun : Monitor;
  return <IconButton icon={icon} label={`Thème ${LABEL[pref]} (changer)`} onClick={() => setPref(NEXT[pref])} />;
}
