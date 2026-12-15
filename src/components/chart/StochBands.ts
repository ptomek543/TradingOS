import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { StochConfig } from "@/lib/settings";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Bands = Pick<StochConfig, "upper" | "lower" | "background">;

/**
 * Draws a Stochastic pane's upper/lower limit lines (dashed) and the
 * "Hlines Background" fill between them, under the plots.
 */
export class StochBands implements ISeriesPrimitive<Time> {
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate?: () => void;
  private readonly views: IPrimitivePaneView[];

  constructor(private bands: Bands) {
    const renderer: IPrimitivePaneRenderer = { draw: (t) => this.draw(t) };
    this.views = [{ zOrder: () => "bottom", renderer: () => renderer }];
  }

  attached({ series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.series = null;
    this.requestUpdate = undefined;
  }

  setBands(bands: Bands) {
    this.bands = bands;
    this.requestUpdate?.();
  }

  paneViews() {
    return this.views;
  }

  private draw(target: Target) {
    const series = this.series;
    if (!series) return;
    const { upper, lower, background } = this.bands;
    const yUp = series.priceToCoordinate(upper.value);
    const yLo = series.priceToCoordinate(lower.value);
    if (yUp == null || yLo == null) return;

    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, verticalPixelRatio: vr, horizontalPixelRatio: hr }) => {
      const width = bitmapSize.width;
      if (background.visible) {
        ctx.globalAlpha = background.opacity;
        ctx.fillStyle = background.color;
        const top = Math.round(Math.min(yUp, yLo) * vr);
        ctx.fillRect(0, top, width, Math.round(Math.max(yUp, yLo) * vr) - top);
        ctx.globalAlpha = 1;
      }
      ctx.lineWidth = Math.max(1, Math.floor(hr));
      ctx.setLineDash([4 * hr, 4 * hr]);
      for (const level of [
        { y: yUp, cfg: upper },
        { y: yLo, cfg: lower },
      ]) {
        if (!level.cfg.visible) continue;
        const y = Math.round(level.y * vr) + 0.5;
        ctx.strokeStyle = level.cfg.color;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });
  }
}
