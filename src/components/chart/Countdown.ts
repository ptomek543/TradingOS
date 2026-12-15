import type {
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import { barStart, intervalSeconds, type Candle, type Interval } from "@/lib/market/types";

/** Height of the price-axis label the countdown sits under. */
const LABEL_H = 19;

/** Time left in the current bar, shown under the last-price label like TradingView. */
export class Countdown implements ISeriesPrimitive<Time> {
  enabled = true;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate?: () => void;
  private timer?: ReturnType<typeof setInterval>;
  private readonly view: ISeriesPrimitiveAxisView;

  constructor(
    private getLast: () => Candle | undefined,
    private getInterval: () => Interval,
    private colors: () => { back: string; text: string },
  ) {
    this.view = {
      coordinate: () => {
        const last = this.getLast();
        const y = last ? this.series?.priceToCoordinate(last.close) : null;
        return (y ?? -100) + LABEL_H;
      },
      text: () => this.text(),
      textColor: () => this.colors().text,
      backColor: () => this.colors().back,
      visible: () => this.enabled && this.text() !== "",
      tickVisible: () => false,
    };
  }

  attached({ series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.series = series;
    this.requestUpdate = requestUpdate;
    this.timer = setInterval(() => this.requestUpdate?.(), 1000);
  }

  detached() {
    clearInterval(this.timer);
    this.series = null;
    this.requestUpdate = undefined;
  }

  priceAxisViews() {
    return [this.view];
  }

  private text() {
    const last = this.getLast();
    if (!last) return "";
    const iv = this.getInterval();
    const now = Math.floor(Date.now() / 1000);
    const start = barStart(now, iv);
    // Only while the newest bar on the chart is the one forming now.
    if (last.time !== start) return "";
    return format(start + intervalSeconds(iv) - now);
  }
}

function format(sec: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d) return `${d}d ${pad(h)}h`;
  if (h) return `${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}
