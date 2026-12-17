"use client";

import type { ThemePreference } from "@morph/contracts";
import {
  Button,
  colorTokenNames,
  Icon,
  IconButton,
  iconSizes,
  motion,
  spacing,
  TextField,
  Tooltip,
  typeScale,
} from "@morph/design-system";
import { ArrowLeft, ArrowRight, Layers, RotateCw, Search } from "lucide-react";
import { useState } from "react";
import { getBridge } from "../../../lib/bridge";
import { useShell } from "../../../lib/store";
import { useShellSync } from "../../../lib/use-shell-sync";

/** DEVELOPMENT-ONLY verification surface for tokens and primitives. Not product UI. */
export default function DesignSystemVerification() {
  useShellSync();
  const connected = useShell((s) => s.connected === true);
  const theme = useShell((s) => s.theme);
  const [themeError, setThemeError] = useState<string | null>(null);
  const setTheme = async (preference: ThemePreference) => {
    const bridge = getBridge();
    if (!bridge) return;
    const result = await bridge.theme.set(preference);
    if (result.ok) useShell.getState().setTheme(result.value);
    setThemeError(result.ok ? null : result.error.message);
  };
  return (
    <main className="flex flex-col gap-8 bg-canvas p-8">
      <header className="flex flex-col gap-1 border-b border-border pb-4">
        <p className="font-mono text-meta text-warning">
          DEVELOPMENT VERIFICATION SURFACE · NOT PRODUCT UI
        </p>
        <h1 className="text-heading-lg">Design system</h1>
      </header>

      <section aria-labelledby="theme-h" className="flex flex-col gap-2">
        <h2 id="theme-h" className="text-heading-sm">
          Theme
        </h2>
        <div className="flex gap-2">
          {(["system", "light", "dark"] as const).map((p) => (
            <Button
              key={p}
              disabled={!connected}
              variant={connected && theme?.preference === p ? "primary" : "secondary"}
              onClick={() => void setTheme(p)}
            >
              {p}
            </Button>
          ))}
        </div>
        {!connected ? (
          <p className="text-meta text-text-secondary">
            Theme switching requires the desktop bridge; following the OS setting.
          </p>
        ) : null}
        {themeError ? <p className="text-meta text-error">{themeError}</p> : null}
      </section>

      <section aria-labelledby="color-h" className="flex flex-col gap-2">
        <h2 id="color-h" className="text-heading-sm">
          Color tokens
        </h2>
        <ul className="grid grid-cols-4 gap-2">
          {colorTokenNames.map((name) => (
            <li
              key={name}
              className="flex items-center gap-2 rounded-menu border border-border bg-elevated p-2"
            >
              <span
                className="size-6 rounded-control border border-border"
                style={{ background: `var(--morph-${name})` }}
              />
              <span className="font-mono text-meta">{name}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="type-h" className="flex flex-col gap-2">
        <h2 id="type-h" className="text-heading-sm">
          Type scale
        </h2>
        {Object.entries(typeScale).map(([name, [size, lh, weight]]) => (
          <p key={name} style={{ fontSize: size, lineHeight: `${lh}px`, fontWeight: weight }}>
            {name}: Inter {size}/{lh}/{weight}
          </p>
        ))}
        <p className="font-mono text-ui">Geist Mono · https://example.com/path?id=42</p>
      </section>

      <section aria-labelledby="prim-h" className="flex flex-col gap-3">
        <h2 id="prim-h" className="text-heading-sm">
          Primitives
        </h2>
        <div className="flex items-center gap-2">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button disabled>Disabled</Button>
          <Tooltip content="Back">
            <IconButton icon={ArrowLeft} label="Back" />
          </Tooltip>
          <IconButton icon={ArrowRight} label="Forward" />
          <IconButton icon={RotateCw} label="Reload" />
        </div>
        <div className="max-w-md">
          <TextField
            mono
            aria-label="Address (verification sample)"
            placeholder="Search or enter address"
          />
        </div>
        <div className="flex items-end gap-3">
          {iconSizes.map((s) => (
            <Icon key={s} icon={s === 20 ? Layers : Search} size={s} label={`${s}px icon`} />
          ))}
        </div>
      </section>

      <section aria-labelledby="space-h" className="flex flex-col gap-2">
        <h2 id="space-h" className="text-heading-sm">
          Spacing and motion
        </h2>
        <div className="flex items-end gap-2">
          {spacing.map((s) => (
            <span key={s} className="bg-accent" style={{ width: s, height: s }} title={`${s}px`} />
          ))}
        </div>
        <p className="font-mono text-meta text-text-secondary">
          {Object.entries(motion)
            .map(([k, v]) => `${k} ${v}ms`)
            .join(" · ")}
        </p>
      </section>
    </main>
  );
}
