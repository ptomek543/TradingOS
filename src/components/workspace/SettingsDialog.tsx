"use client";

import { useState } from "react";
import { Button, Checkbox, ColorInput, Modal, SectionTitle, Select, Tabs } from "@/components/ui/controls";
import { TIME_ZONES } from "@/lib/time";
import { DEFAULT_THEME, type Theme } from "@/lib/settings";

type Props = {
  initial: Theme;
  /** Applies a change live, so the page previews it. */
  onChange: (t: Theme) => void;
  onClose: () => void;
};

type ColorKey = {
  [K in keyof Theme]-?: Theme[K] extends string ? K : never;
}[keyof Theme];
type FlagKey = {
  [K in keyof Theme]-?: Theme[K] extends boolean ? K : never;
}[keyof Theme];
type Tab = "appearance" | "candles";

export function SettingsDialog({ initial, onChange, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("appearance");
  const [theme, setTheme] = useState(initial);
  // Snapshot at open: Cancel restores this even though `initial` may re-render.
  const [original] = useState(initial);

  const update = (patch: Partial<Theme>) => {
    const next = { ...theme, ...patch };
    setTheme(next);
    onChange(next);
  };

  const cancel = () => {
    onChange(original);
    onClose();
  };

  const color = (key: ColorKey, label: string) => (
    <div className="flex items-center justify-between">
      <span className="text-sm">{label}</span>
      <ColorInput value={theme[key]} onChange={(v) => update({ [key]: v })} />
    </div>
  );

  /** TradingView-style row: on/off, then the up and down colors. */
  const pair = (flag: FlagKey, label: string, up: ColorKey, down: ColorKey) => (
    <div className="flex items-center justify-between">
      <Checkbox label={label} checked={theme[flag]} onChange={(v) => update({ [flag]: v })} />
      <div className="flex gap-2">
        <ColorInput title={`${label}: up`} value={theme[up]} onChange={(v) => update({ [up]: v })} />
        <ColorInput title={`${label}: down`} value={theme[down]} onChange={(v) => update({ [down]: v })} />
      </div>
    </div>
  );

  return (
    <Modal
      title="Settings"
      tabs={
        <Tabs
          tabs={[
            { value: "appearance", label: "Appearance" },
            { value: "candles", label: "Candles" },
          ]}
          value={tab}
          onChange={setTab}
        />
      }
      onClose={cancel}
      footer={
        <>
          <Button onClick={() => update(DEFAULT_THEME)}>Reset colors</Button>
          <Button className="ml-auto" onClick={cancel}>
            Cancel
          </Button>
          <Button primary onClick={onClose}>
            Ok
          </Button>
        </>
      }
    >
      {tab === "appearance" ? (
        <>
          <SectionTitle>Page</SectionTitle>
          <div className="space-y-2">
            {color("background", "Background")}
            {color("panel", "Panels (toolbar, watchlist)")}
            {color("border", "Borders")}
            {color("text", "Text")}
            {color("accent", "Accent")}
          </div>

          <SectionTitle>Chart</SectionTitle>
          <div className="space-y-2">
            {color("chartBackground", "Chart background")}
            <div className="flex items-center justify-between">
              <div className="space-y-2">
                <Checkbox
                  label="Vertical grid lines"
                  checked={theme.gridVertical}
                  onChange={(gridVertical) => update({ gridVertical })}
                />
                <Checkbox
                  label="Horizontal grid lines"
                  checked={theme.gridHorizontal}
                  onChange={(gridHorizontal) => update({ gridHorizontal })}
                />
              </div>
              <ColorInput title="Grid color" value={theme.gridColor} onChange={(gridColor) => update({ gridColor })} />
            </div>
          </div>

          <SectionTitle>Time</SectionTitle>
          <div className="flex items-center justify-between">
            <span className="text-sm">Time zone</span>
            <Select value={theme.timeZone} options={TIME_ZONES} onChange={(timeZone) => update({ timeZone })} />
          </div>
        </>
      ) : (
        <>
          <SectionTitle>Candles</SectionTitle>
          <div className="mb-1 flex justify-end gap-2 text-[11px] text-[var(--muted)]">
            <span className="w-10 text-center">Up</span>
            <span className="w-10 text-center">Down</span>
          </div>
          <div className="space-y-2">
            {pair("bodyVisible", "Body", "upColor", "downColor")}
            {pair("candleBorders", "Borders", "borderUpColor", "borderDownColor")}
            {pair("wickVisible", "Wick", "wickUpColor", "wickDownColor")}
          </div>

          <SectionTitle>Extras</SectionTitle>
          <div className="space-y-2">
            <Checkbox
              label="Last price line"
              checked={theme.priceLine}
              onChange={(priceLine) => update({ priceLine })}
            />
            <Checkbox
              label="Countdown to bar close"
              checked={theme.countdown}
              onChange={(countdown) => update({ countdown })}
            />
            <Checkbox
              label="Volume bars"
              checked={theme.showVolume}
              onChange={(showVolume) => update({ showVolume })}
            />
          </div>
        </>
      )}
    </Modal>
  );
}
