"use client";

import { useState } from "react";
import {
  Button,
  Checkbox,
  ColorInput,
  Modal,
  NumberInput,
  Select,
  Tabs,
} from "@/components/ui/controls";
import { defaultStoch, type PlotConfig, type StochConfig } from "@/lib/settings";

type Props = {
  /** The Stochastic as it was when the dialog opened. */
  initial: StochConfig;
  /** Applies a change live, so the chart previews it. */
  onChange: (cfg: StochConfig) => void;
  onClose: () => void;
};

const WIDTHS = [1, 2, 3, 4].map((w) => ({ value: w as PlotConfig["width"], label: `${w}px` }));
const STYLES: { value: PlotConfig["style"]; label: string }[] = [
  { value: "line", label: "Line" },
  { value: "histogram", label: "Histogram" },
];

/** Settings dialog modelled on TradingView's Stochastic: Inputs + Style tabs. */
export function StochDialog({ initial, onChange, onClose }: Props) {
  const [tab, setTab] = useState<"inputs" | "style">("inputs");
  const [cfg, setCfg] = useState(initial);
  // Snapshot at open: Cancel restores this even though `initial` may re-render.
  const [original] = useState(initial);

  const update = (patch: Partial<StochConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    onChange(next);
  };

  const cancel = () => {
    onChange(original);
    onClose();
  };

  return (
    <Modal
      title="Stoch"
      onClose={cancel}
      tabs={
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "inputs", label: "Inputs" },
            { value: "style", label: "Style" },
          ]}
        />
      }
      footer={
        <>
          <Select
            title="Defaults"
            value=""
            options={[
              { value: "", label: "Defaults" },
              { value: "reset", label: "Reset settings" },
            ]}
            onChange={(v) => v === "reset" && update({ ...defaultStoch(cfg.id), hidden: cfg.hidden })}
          />
          <Button className="ml-auto" onClick={cancel}>
            Cancel
          </Button>
          <Button primary onClick={onClose}>
            Ok
          </Button>
        </>
      }
    >
      {tab === "inputs" ? (
        <div className="grid grid-cols-[140px_1fr] items-center gap-y-4">
          <span className="text-sm">%K Length</span>
          <NumberInput min={1} max={1000} value={cfg.kLength} onChange={(v) => update({ kLength: Math.round(v) })} />
          <span className="text-sm">%K Smoothing</span>
          <NumberInput min={1} max={1000} value={cfg.kSmoothing} onChange={(v) => update({ kSmoothing: Math.round(v) })} />
          <span className="text-sm">%D Smoothing</span>
          <NumberInput min={1} max={1000} value={cfg.dSmoothing} onChange={(v) => update({ dSmoothing: Math.round(v) })} />
        </div>
      ) : (
        <div className="grid grid-cols-[150px_auto_1fr] items-center gap-x-2 gap-y-3.5">
          <PlotRow label="%K" plot={cfg.k} onChange={(k) => update({ k })} />
          <PlotRow label="%D" plot={cfg.d} onChange={(d) => update({ d })} />

          {(["upper", "lower"] as const).map((which) => {
            const lvl = cfg[which];
            return (
              <Row key={which}>
                <Checkbox
                  label={which === "upper" ? "UpperLimit" : "LowerLimit"}
                  checked={lvl.visible}
                  onChange={(visible) => update({ [which]: { ...lvl, visible } })}
                />
                <ColorInput value={lvl.color} onChange={(color) => update({ [which]: { ...lvl, color } })} />
                <NumberInput
                  className="w-24"
                  min={0}
                  max={100}
                  value={lvl.value}
                  onChange={(value) => update({ [which]: { ...lvl, value } })}
                />
              </Row>
            );
          })}

          <Row>
            <Checkbox
              label="Hlines Background"
              checked={cfg.background.visible}
              onChange={(visible) => update({ background: { ...cfg.background, visible } })}
            />
            <ColorInput
              value={cfg.background.color}
              onChange={(color) => update({ background: { ...cfg.background, color } })}
            />
            <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
              Opacity
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(cfg.background.opacity * 100)}
                onChange={(e) =>
                  update({ background: { ...cfg.background, opacity: Number(e.target.value) / 100 } })
                }
                className="w-20 accent-[var(--accent)]"
              />
              <span className="w-8 tabular-nums">{Math.round(cfg.background.opacity * 100)}%</span>
            </label>
          </Row>
        </div>
      )}
    </Modal>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function PlotRow({
  label,
  plot,
  onChange,
}: {
  label: string;
  plot: PlotConfig;
  onChange: (p: PlotConfig) => void;
}) {
  return (
    <>
      <Checkbox label={label} checked={plot.visible} onChange={(visible) => onChange({ ...plot, visible })} />
      <ColorInput value={plot.color} onChange={(color) => onChange({ ...plot, color })} />
      <div className="flex gap-2">
        <Select title="Plot style" value={plot.style} options={STYLES} onChange={(style) => onChange({ ...plot, style })} />
        {plot.style === "line" && (
          <Select title="Line width" value={plot.width} options={WIDTHS} onChange={(width) => onChange({ ...plot, width })} />
        )}
      </div>
    </>
  );
}
