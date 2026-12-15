"use client";

import { useState } from "react";
import { Button, Checkbox, ColorInput, Modal, SectionTitle } from "@/components/ui/controls";
import { DEFAULT_THEME, type Theme } from "@/lib/settings";

type Props = {
  initial: Theme;
  /** Applies a change live, so the page previews it. */
  onChange: (t: Theme) => void;
  onClose: () => void;
};

type ColorKey = { [K in keyof Theme]: Theme[K] extends string ? K : never }[keyof Theme];

export function SettingsDialog({ initial, onChange, onClose }: Props) {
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

  return (
    <Modal
      title="Settings"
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

      <SectionTitle>Candles</SectionTitle>
      <div className="space-y-2">
        {color("upColor", "Up candle")}
        {color("downColor", "Down candle")}
        {color("wickUpColor", "Up wick")}
        {color("wickDownColor", "Down wick")}
        <Checkbox
          label="Candle borders"
          checked={theme.candleBorders}
          onChange={(candleBorders) => update({ candleBorders })}
        />
        <Checkbox label="Volume" checked={theme.showVolume} onChange={(showVolume) => update({ showVolume })} />
      </div>
    </Modal>
  );
}
