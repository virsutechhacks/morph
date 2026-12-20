"use client";

import type { SpaceAppearance, ThemePreference } from "@morph/contracts";
import { paletteNames, palettes, SegmentedControl, Switch } from "@morph/design-system";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { appearanceOf, saveSpaceAppearance } from "../../lib/appearance";
import { setThemePreference, useShell } from "../../lib/store";

/**
 * Space appearance popover (P14E). Edits preview immediately on the chrome of the active space and
 * are saved through main's validated preferences when the popover closes. Purely visual: nothing
 * here reaches a website, a Morph surface or any request.
 */
export function AppearancePopover() {
  const overlay = useShell((s) => s.overlay);
  const spaceId = overlay?.kind === "appearance" ? overlay.spaceId : null;
  if (!spaceId) return null;
  return <Popover key={spaceId} spaceId={spaceId} />;
}

function Popover({ spaceId }: { spaceId: string }) {
  const snapshot = useShell((s) => s.snapshot);
  const chosen = useShell((s) => s.preferences?.appearance.spaces);
  const theme = useShell((s) => s.theme);
  const close = useShell((s) => s.closeOverlay);
  const setPreview = useShell((s) => s.setAppearancePreview);
  const space = snapshot?.spaces.find((s) => s.id === spaceId);
  const saved = appearanceOf(snapshot, spaceId, chosen);
  const [draft, setDraft] = useState<SpaceAppearance>(saved);
  const [reset, setReset] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState({ top: 88, left: 12 });
  const scheme = theme?.resolved ?? "light";

  // Anchor beneath the space's palette button, inside the window.
  useLayoutEffect(() => {
    const button = document.querySelector<HTMLElement>("[data-testid='appearance-button']");
    const r = button?.getBoundingClientRect();
    if (r)
      setAnchor({
        top: r.bottom + 6,
        left: Math.max(8, Math.min(r.left - 12, window.innerWidth - 316)),
      });
    panel.current?.querySelector<HTMLElement>("input[type='radio']:checked")?.focus();
  }, []);

  const update = (patch: Partial<SpaceAppearance>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setReset(false);
    setPreview({ spaceId, appearance: next });
  };
  const finish = () => {
    setPreview(null);
    close();
    if (reset) void saveSpaceAppearance(spaceId, null);
    else if (JSON.stringify(draft) !== JSON.stringify(saved))
      void saveSpaceAppearance(spaceId, draft);
    document.querySelector<HTMLElement>("[data-testid='appearance-button']")?.focus();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finishRef.current();
      }
    };
    const pointer = (e: PointerEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) finishRef.current();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", pointer, true);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", pointer, true);
    };
  }, []);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={`Appearance of ${space?.name ?? "space"}`}
      data-testid="appearance-popover"
      className="overlay-surface popover-in ap fixed z-50"
      style={{ top: anchor.top, left: anchor.left }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3>Appearance</h3>
        <span className="truncate text-[12px] text-(--morph-text-secondary-chrome)">
          {space?.name}
        </span>
      </div>
      <div className="ap-preview" data-gradient={draft.gradient || undefined} aria-hidden>
        <i />
        <i style={{ width: "38%" }} />
        <i style={{ width: "22%", marginLeft: "auto" }} />
      </div>
      <div>
        <p className="ap-label">Mode</p>
        <SegmentedControl<ThemePreference>
          label="Mode"
          value={theme?.preference ?? "system"}
          options={[
            { value: "system", label: "System" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          onChange={(value) => void setThemePreference(value)}
          className="w-full [&>*]:flex-1"
        />
      </div>
      <div>
        <p className="ap-label" id="ap-palette">
          Colour
        </p>
        {/* Native radios: arrow keys, focus and screen-reader semantics come from the platform. */}
        <div className="ap-swatches" role="radiogroup" aria-labelledby="ap-palette">
          {[...paletteNames, "custom" as const].map((name) => {
            const p = name === "custom" ? null : palettes[name];
            const checked = draft.palette === name;
            const swatch = p
              ? `linear-gradient(135deg, ${p.tint[scheme]} 0 45%, ${p.accent[scheme]} 45% 100%)`
              : draft.custom && checked
                ? draft.custom
                : "conic-gradient(#E8A0A0, #E8D8A0, #A0E8B0, #A0C8E8, #C0A0E8, #E8A0A0)";
            return (
              <label
                key={name}
                className="ap-swatch"
                title={p?.label ?? "Custom colour"}
                data-checked={checked || undefined}
                style={{
                  ["--swatch" as string]: swatch,
                  ["--swatch-ring" as string]: p?.accent[scheme] ?? draft.custom ?? "#7B61FF",
                }}
              >
                <input
                  type="radio"
                  name="ap-palette"
                  value={name}
                  checked={checked}
                  aria-label={p?.label ?? "Custom colour"}
                  onChange={() =>
                    update(
                      name === "custom"
                        ? { palette: "custom", custom: draft.custom ?? "#7B61FF" }
                        : { palette: name },
                    )
                  }
                />
              </label>
            );
          })}
        </div>
        {draft.palette === "custom" && (
          <div className="ap-row mt-3">
            <label htmlFor="ap-custom">Custom colour</label>
            <input
              id="ap-custom"
              type="color"
              className="ap-well"
              value={draft.custom ?? "#7B61FF"}
              onChange={(e) =>
                update({ palette: "custom", custom: e.currentTarget.value.toUpperCase() })
              }
            />
          </div>
        )}
      </div>
      <div className="ap-row">
        <label htmlFor="ap-gradient">Gradient</label>
        <Switch
          id="ap-gradient"
          checked={draft.gradient}
          onCheckedChange={(gradient) => update({ gradient })}
        />
      </div>
      <div>
        <div className="ap-row mb-1.5">
          <label htmlFor="ap-intensity">Tint intensity</label>
          <span className="text-[12px] tabular-nums text-(--morph-text-secondary-chrome)">
            {draft.intensity}%
          </span>
        </div>
        <input
          id="ap-intensity"
          type="range"
          min={0}
          max={100}
          step={5}
          value={draft.intensity}
          aria-valuetext={`${draft.intensity} percent`}
          className="ap-range"
          onChange={(e) => update({ intensity: Number(e.currentTarget.value) })}
        />
      </div>
      <p className="ap-note">
        Colours only this space’s browser frame. Spaces share cookies and sign-ins; websites and
        Morph results are not changed.
      </p>
      <div className="ap-footer">
        <button
          type="button"
          className="chrome-button text-(--morph-text-secondary-chrome)"
          onClick={() => {
            const fallback = appearanceOf(snapshot, spaceId, {});
            setDraft(fallback);
            setPreview({ spaceId, appearance: fallback });
            setReset(true);
          }}
        >
          Reset to Default
        </button>
        <button
          type="button"
          className="h-7 rounded-[7px] bg-(--space-accent) px-3 text-[13px] font-medium text-(--space-accent-foreground)"
          onClick={finish}
        >
          Done
        </button>
      </div>
    </div>
  );
}
