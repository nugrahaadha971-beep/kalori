import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import {
  WATER_DEFAULT_TARGET_ML,
  WATER_MAX_TARGET_ML,
  WATER_MIN_TARGET_ML,
  localDate,
  normalizeWaterTarget,
  waterFromLog,
} from '../lib';
import { WATER_TARGET_SETTING_KEY, saveWaterTarget } from '../repo';
import { dateRangeEndingAt, fmtKcal } from '../ui';

export function HydrationHistoryCard() {
  const today = localDate();
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const allWaters = useLiveQuery(() => db.waters.toArray(), []);
  const allLogs = useLiveQuery(() => db.foodLogs.toArray(), []);
  const targetSetting = useLiveQuery(
    () => db.settings.get(WATER_TARGET_SETTING_KEY),
    []
  );

  const targetMl = useMemo(
    () =>
      targetSetting !== undefined
        ? normalizeWaterTarget(targetSetting.value)
        : WATER_DEFAULT_TARGET_ML,
    [targetSetting]
  );

  const [targetInput, setTargetInput] = useState(String(WATER_DEFAULT_TARGET_ML));
  const [targetMsg, setTargetMsg] = useState<string | null>(null);
  const [targetErr, setTargetErr] = useState<string | null>(null);

  useEffect(() => {
    setTargetInput(String(targetMl));
  }, [targetMl]);

  useEffect(() => {
    if (!targetMsg) return;
    const t = window.setTimeout(() => setTargetMsg(null), 3500);
    return () => window.clearTimeout(t);
  }, [targetMsg]);

  const chart = useMemo(() => {
    const dates = dateRangeEndingAt(today, windowDays);
    const byDate = new Map<string, number>();
    for (const w of allWaters ?? []) {
      byDate.set(w.date, (byDate.get(w.date) ?? 0) + (w.ml > 0 ? w.ml : 0));
    }
    for (const l of allLogs ?? []) {
      const ml = waterFromLog(l);
      if (ml > 0) {
        byDate.set(l.date, (byDate.get(l.date) ?? 0) + ml);
      }
    }

    const points = dates.map((d) => ({
      date: d,
      ml: Math.round(byDate.get(d) ?? 0),
    }));

    const maxData = points.reduce((m, p) => Math.max(m, p.ml), 0);
    const yMax = Math.max(targetMl * 1.15, maxData * 1.1, 1000);
    const avgMl = points.length
      ? Math.round(points.reduce((s, p) => s + p.ml, 0) / points.length)
      : 0;
    const metDays = points.filter((p) => p.ml >= targetMl).length;

    const svgW = 560;
    const svgH = 200;
    const padL = 48;
    const padR = 12;
    const padT = 16;
    const padB = 30;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;
    const step = plotW / Math.max(1, points.length);
    const barW = Math.max(4, Math.min(34, step * 0.65));
    const yAt = (v: number) => padT + plotH - (Math.min(yMax, Math.max(0, v)) / yMax) * plotH;

    return { points, yMax, avgMl, metDays, svgW, svgH, padL, padR, padT, padB, plotH, step, barW, yAt };
  }, [allWaters, allLogs, today, windowDays, targetMl]);

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    setTargetErr(null);
    setTargetMsg(null);
    const val = Number(targetInput.trim().replace(',', '.'));
    if (!Number.isFinite(val) || val < WATER_MIN_TARGET_ML || val > WATER_MAX_TARGET_ML) {
      setTargetErr(
        `Target hidrasi harus antara ${fmtKcal(WATER_MIN_TARGET_ML)} sampai ${fmtKcal(WATER_MAX_TARGET_ML)} ml.`
      );
      return;
    }
    try {
      await saveWaterTarget(val);
      setTargetMsg(`Target hidrasi disimpan: ${fmtKcal(Math.round(val))} ml.`);
    } catch (err) {
      setTargetErr(err instanceof Error ? err.message : 'Gagal menyimpan target hidrasi.');
    }
  };

  return (
    <div className="pk-card rounded-2xl p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pk-divider pb-3">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight pk-text leading-tight">
            Hidrasi ({windowDays} Hari)
          </h2>
          <p className="text-xs pk-text-muted mt-1 tabular-nums">
            Rata-rata {fmtKcal(chart.avgMl)} ml/hari · {chart.metDays}/{windowDays} hari mencapai target ({fmtKcal(targetMl)} ml)
          </p>
        </div>
        <div className="grid grid-cols-2 gap-1 pk-surface-alt p-1 rounded-xl shrink-0">
          {([7, 30] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWindowDays(w)}
              className={`min-h-[44px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                windowDays === w
                  ? 'pk-btn-primary'
                  : 'pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {w} hari
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSaveTarget} className="flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-[140px]">
          <label
            htmlFor="history-water-target"
            className="block text-xs font-semibold pk-text-secondary mb-1"
          >
            Target harian ({fmtKcal(WATER_MIN_TARGET_ML)}–{fmtKcal(WATER_MAX_TARGET_ML)} ml)
          </label>
          <input
            id="history-water-target"
            type="text"
            inputMode="numeric"
            value={targetInput}
            onChange={(e) => setTargetInput(e.target.value)}
            className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm font-bold tabular-nums focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="min-h-[44px] px-4 rounded-xl pk-btn-primary text-sm font-bold whitespace-nowrap"
        >
          Simpan target
        </button>
      </form>

      {targetErr && (
        <p className="text-xs font-bold pk-danger-text" role="alert">
          {targetErr}
        </p>
      )}
      {targetMsg && (
        <p className="text-xs font-bold pk-accent-text" role="status">
          {targetMsg}
        </p>
      )}

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${chart.svgW} ${chart.svgH}`}
          className="w-full h-auto block"
          role="img"
          aria-label={`Grafik hidrasi ${windowDays} hari terakhir`}
        >
          {[0, 0.5, 1].map((frac) => {
            const val = Math.round(chart.yMax * frac);
            const y = chart.yAt(val);
            return (
              <g key={frac}>
                <line
                  x1={chart.padL}
                  x2={chart.svgW - chart.padR}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-white/10"
                  strokeWidth="1"
                />
                <text
                  x={chart.padL - 6}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] tabular-nums"
                >
                  {fmtKcal(val)}
                </text>
              </g>
            );
          })}

          {chart.points.map((pt, i) => {
            const cx = chart.padL + i * chart.step + chart.step / 2;
            const barTop = chart.yAt(pt.ml);
            const barH = Math.max(0, chart.padT + chart.plotH - barTop);
            const showTick =
              windowDays === 7 ||
              i === 0 ||
              i === chart.points.length - 1 ||
              i % 7 === 0;
            const met = pt.ml >= targetMl;
            return (
              <g key={pt.date}>
                {pt.ml > 0 && (
                  <rect
                    x={cx - chart.barW / 2}
                    y={barTop}
                    width={chart.barW}
                    height={barH}
                    rx="3"
                    className={
                      met
                        ? 'fill-emerald-500 dark:fill-emerald-400'
                        : 'fill-sky-500 dark:fill-sky-400'
                    }
                  >
                    <title>{`${pt.date}: ${fmtKcal(pt.ml)} ml`}</title>
                  </rect>
                )}
                {showTick && (
                  <text
                    x={cx}
                    y={chart.svgH - 8}
                    textAnchor="middle"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] tabular-nums"
                  >
                    {pt.date.slice(8)}/{pt.date.slice(5, 7)}
                  </text>
                )}
              </g>
            );
          })}

          <line
            x1={chart.padL}
            x2={chart.svgW - chart.padR}
            y1={chart.yAt(targetMl)}
            y2={chart.yAt(targetMl)}
            stroke="currentColor"
            className="text-emerald-600 dark:text-emerald-300"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          >
            <title>{`Target: ${fmtKcal(targetMl)} ml`}</title>
          </line>
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs pk-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-sky-500 dark:bg-sky-400" aria-hidden="true" />
          Hidrasi harian
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-emerald-500 dark:bg-emerald-400" aria-hidden="true" />
          Mencapai target
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-emerald-600 dark:border-emerald-300" aria-hidden="true" />
          Garis target ({fmtKcal(targetMl)} ml)
        </span>
      </div>
    </div>
  );
}
