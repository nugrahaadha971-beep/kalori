import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Download,
  Moon,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { db } from '../db';
import { localDate, nutrition, targetFor, tdee, total } from '../lib';
import { deleteWeight, exportBackup, recordBackupNow, restoreBackup, saveWeight } from '../repo';
import type { Macro } from '../types';
import { dateRangeEndingAt, fmtDateShort, fmtGram, fmtKcal, shiftDate } from '../ui';
import { useBackClose } from '../useBackStack';
import { usePWAInstall } from '../usePWAInstall';

interface HistoryViewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenDate: (date: string) => void;
}

const ACTIVITY_OPTIONS = [
  { value: 1.2, label: 'Sangat jarang olahraga (1,2)' },
  { value: 1.375, label: 'Ringan 1–3 hari/minggu (1,375)' },
  { value: 1.55, label: 'Sedang 3–5 hari/minggu (1,55)' },
  { value: 1.725, label: 'Aktif 6–7 hari/minggu (1,725)' },
  { value: 1.9, label: 'Sangat aktif / fisik berat (1,9)' },
];

interface RestorePreview {
  text: string;
  fileName: string;
  schemaVersion: 1 | 2 | 3 | 4;
  foodLogs: number;
  dailyTargets: number;
  importHistory: number;
  favorites: number;
  weights: number;
}

export function HistoryView({
  theme,
  onToggleTheme,
  onOpenDate,
}: HistoryViewProps) {
  const today = localDate();
  const allLogs = useLiveQuery(() => db.foodLogs.toArray(), []);
  const allTargets = useLiveQuery(() => db.dailyTargets.toArray(), []);
  const importCount = useLiveQuery(() => db.importHistory.count(), []);
  const favoriteCount = useLiveQuery(() => db.favorites.count(), []);
  const allWeights = useLiveQuery(() => db.weights.orderBy('date').toArray(), []);

  const [daysWindow, setDaysWindow] = useState<7 | 30>(7);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  // Berat badan
  const [weightWindow, setWeightWindow] = useState<30 | 90>(30);
  const [weightDate, setWeightDate] = useState(() => localDate());
  const [weightInput, setWeightInput] = useState('');
  const [weightMsg, setWeightMsg] = useState<string | null>(null);
  const [weightErr, setWeightErr] = useState<string | null>(null);

  // Target harian form
  const currentTarget = useMemo(
    () => targetFor(today, allTargets ?? []),
    [today, allTargets]
  );
  const [targetKcal, setTargetKcal] = useState('');
  const [targetP, setTargetP] = useState('');
  const [targetC, setTargetC] = useState('');
  const [targetF, setTargetF] = useState('');
  const [targetMsg, setTargetMsg] = useState<string | null>(null);
  const [targetErr, setTargetErr] = useState<string | null>(null);
  const prefilledRef = useRef(false);

  useEffect(() => {
    if (prefilledRef.current || allTargets === undefined) return;
    prefilledRef.current = true;
    if (currentTarget) {
      setTargetKcal(String(currentTarget.kcal));
      setTargetP(String(currentTarget.proteinG));
      setTargetC(String(currentTarget.carbsG));
      setTargetF(String(currentTarget.fatG));
    }
  }, [allTargets, currentTarget]);

  // Kalkulator TDEE
  const [sex, setSex] = useState<'pria' | 'wanita'>('pria');
  const [kg, setKg] = useState('68');
  const [cm, setCm] = useState('170');
  const [age, setAge] = useState('28');
  const [activity, setActivity] = useState(1.55);

  const calculatedTdee = useMemo(() => {
    const kgN = Number(kg.replace(',', '.'));
    const cmN = Number(cm.replace(',', '.'));
    const ageN = Number(age.replace(',', '.'));
    if (!(kgN > 0 && cmN > 0 && ageN > 0)) return null;
    if (![kgN, cmN, ageN].every(Number.isFinite)) return null;
    return tdee(sex, kgN, cmN, ageN, activity);
  }, [sex, kg, cm, age, activity]);

  // Backup & Restore
  const fileRef = useRef<HTMLInputElement>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [backupErr, setBackupErr] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  // PWA Install
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useBackClose(restorePreview !== null, () => setRestorePreview(null));
  useBackClose(showIOSGuide, () => setShowIOSGuide(false));

  // Aggregate daily logs
  const chartData = useMemo(() => {
    const byDate = new Map<string, Macro[]>();
    for (const log of allLogs ?? []) {
      const list = byDate.get(log.date) ?? [];
      list.push(nutrition(log));
      byDate.set(log.date, list);
    }

    const dates = dateRangeEndingAt(today, daysWindow);
    const points = dates.map((d) => {
      const list = byDate.get(d);
      const hasLog = !!list && list.length > 0;
      const sum = hasLog ? total(list) : { kcal: 0, p: 0, c: 0, f: 0 };
      const t = targetFor(d, allTargets ?? []);
      return {
        date: d,
        hasLog,
        macros: sum,
        target: t?.kcal ?? null,
      };
    });

    const logged = points.filter((p) => p.hasLog);
    const avgMacros =
      logged.length > 0
        ? {
            kcal: total(logged.map((l) => l.macros)).kcal / logged.length,
            p: total(logged.map((l) => l.macros)).p / logged.length,
            c: total(logged.map((l) => l.macros)).c / logged.length,
            f: total(logged.map((l) => l.macros)).f / logged.length,
          }
        : null;

    const maxVal = Math.max(
      1000,
      ...points.map((p) => Math.max(p.macros.kcal, p.target ?? 0))
    );
    const yMax = Math.ceil(maxVal / 500) * 500;

    return { points, loggedCount: logged.length, avgMacros, yMax };
  }, [allLogs, allTargets, today, daysWindow]);

  const activePoint = useMemo(() => {
    if (!selectedDay) return null;
    return chartData.points.find((p) => p.date === selectedDay) ?? null;
  }, [chartData.points, selectedDay]);

  const applyTdeeToForm = (delta: number) => {
    if (!calculatedTdee) return;
    const kcalVal = Math.max(800, calculatedTdee + delta);
    const kgN = Number(kg.replace(',', '.')) || 60;
    const pVal = Math.round(kgN * 1.6);
    const fVal = Math.round((kcalVal * 0.25) / 9);
    const cVal = Math.max(0, Math.round((kcalVal - pVal * 4 - fVal * 9) / 4));
    setTargetKcal(String(kcalVal));
    setTargetP(String(pVal));
    setTargetC(String(cVal));
    setTargetF(String(fVal));
    setTargetMsg('Angka dari kalkulator TDEE sudah diisi. Tekan "Simpan target" untuk menerapkan.');
    setTargetErr(null);
  };

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    setTargetMsg(null);
    setTargetErr(null);
    const kcal = Number(targetKcal.replace(',', '.'));
    const proteinG = Number(targetP.replace(',', '.'));
    const carbsG = Number(targetC.replace(',', '.'));
    const fatG = Number(targetF.replace(',', '.'));

    if ([kcal, proteinG, carbsG, fatG].some((n) => !Number.isFinite(n) || n < 0)) {
      setTargetErr('Semua target harus berupa angka 0 atau lebih.');
      return;
    }
    if (kcal <= 0) {
      setTargetErr('Target kalori harus lebih dari 0.');
      return;
    }

    await db.dailyTargets.put({
      effectiveFrom: today,
      kcal: Math.round(kcal),
      proteinG: Math.round(proteinG),
      carbsG: Math.round(carbsG),
      fatG: Math.round(fatG),
    });
    setTargetMsg(`Target disimpan dan berlaku mulai ${today}.`);
  };

  const handleSaveWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    setWeightMsg(null);
    setWeightErr(null);
    const val = Number(weightInput.trim().replace(',', '.'));
    if (!Number.isFinite(val) || val < 20 || val > 400) {
      setWeightErr('Berat badan harus berupa angka 20 sampai 400 kg.');
      return;
    }
    try {
      await saveWeight(val, weightDate || localDate());
      setWeightMsg(`Berat ${fmtGram(val)} kg disimpan untuk ${weightDate}.`);
      setWeightInput('');
    } catch (err) {
      setWeightErr(err instanceof Error ? err.message : 'Gagal menyimpan berat badan.');
    }
  };

  const handleDeleteWeight = async (date: string) => {
    setWeightErr(null);
    setWeightMsg(null);
    await deleteWeight(date);
    setWeightMsg(`Catatan berat badan tanggal ${date} dihapus.`);
  };

  const handleExport = async () => {
    setBackupErr(null);
    setBackupMsg(null);
    try {
      const blob = await exportBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pencatat-kalori-${today}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      recordBackupNow();
      setBackupMsg(`File backup pencatat-kalori-${today}.json berhasil diunduh.`);
    } catch (err) {
      setBackupErr(err instanceof Error ? err.message : 'Gagal membuat file backup.');
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setBackupErr(null);
    setBackupMsg(null);
    setRestorePreview(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (
        parsed.app !== 'pencatat-kalori' ||
        (parsed.schemaVersion !== 1 &&
          parsed.schemaVersion !== 2 &&
          parsed.schemaVersion !== 3 &&
          parsed.schemaVersion !== 4)
      ) {
        setBackupErr('File bukan backup Pencatat Kalori versi 1, 2, 3, atau 4 yang valid.');
        return;
      }
      setRestorePreview({
        text,
        fileName: file.name,
        schemaVersion: parsed.schemaVersion,
        foodLogs: Array.isArray(parsed.foodLogs) ? parsed.foodLogs.length : 0,
        dailyTargets: Array.isArray(parsed.dailyTargets) ? parsed.dailyTargets.length : 0,
        importHistory: Array.isArray(parsed.importHistory) ? parsed.importHistory.length : 0,
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites.length : 0,
        weights: Array.isArray(parsed.weights) ? parsed.weights.length : 0,
      });
      setRestoreMode('merge');
    } catch {
      setBackupErr('File JSON tidak bisa dibaca atau rusak.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview || restoring) return;
    setRestoring(true);
    setBackupErr(null);
    setBackupMsg(null);
    try {
      await restoreBackup(restorePreview.text, restoreMode);
      setBackupMsg(
        restoreMode === 'replace'
          ? 'Seluruh data berhasil diganti dari file backup.'
          : 'Data backup berhasil digabung dengan data yang ada.'
      );
      setRestorePreview(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isFriendly =
        msg.startsWith('File backup') || msg.startsWith('Format file backup');
      setBackupErr(
        isFriendly
          ? `Restore dibatalkan (database tidak diubah): ${msg}`
          : 'Format backup tidak valid atau gagal diproses. Database tidak diubah.'
      );
    } finally {
      setRestoring(false);
    }
  };

  // SVG chart dimensions
  const svgW = 560;
  const svgH = 220;
  const padL = 44;
  const padR = 12;
  const padT = 16;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const barStep = plotW / chartData.points.length;
  const barW = Math.max(4, Math.min(34, barStep * 0.68));
  const yScale = (val: number) => padT + plotH - (val / chartData.yMax) * plotH;

  const targetStepPath = useMemo(() => {
    const pts = chartData.points;
    let d = '';
    for (let i = 0; i < pts.length; i++) {
      const t = pts[i].target;
      if (t === null) continue;
      const x1 = padL + i * barStep;
      const x2 = x1 + barStep;
      const y = yScale(t);
      if (!d || pts[i - 1]?.target === null) {
        d += `M ${x1.toFixed(1)} ${y.toFixed(1)} L ${x2.toFixed(1)} ${y.toFixed(1)}`;
      } else {
        d += ` L ${x1.toFixed(1)} ${y.toFixed(1)} L ${x2.toFixed(1)} ${y.toFixed(1)}`;
      }
    }
    return d;
  }, [chartData, barStep]);

  const weightChart = useMemo(() => {
    const entries = allWeights ?? [];
    const byDate = new Map(entries.map((w) => [w.date, w.kg]));
    const dates = dateRangeEndingAt(today, weightWindow);
    const points = dates.map((d) => {
      const start7 = shiftDate(d, -6);
      const in7 = entries.filter((w) => w.date >= start7 && w.date <= d);
      const avg7 = in7.length > 0 ? in7.reduce((s, w) => s + w.kg, 0) / in7.length : null;
      return {
        date: d,
        kg: byDate.get(d) ?? null,
        avg7,
      };
    });

    const recorded = points.filter((p) => p.kg !== null) as { date: string; kg: number; avg7: number | null }[];
    const vals = [
      ...recorded.map((p) => p.kg),
      ...points.map((p) => p.avg7).filter((v): v is number => v !== null),
    ];
    const rawMin = vals.length ? Math.min(...vals) : 60;
    const rawMax = vals.length ? Math.max(...vals) : 70;
    const span = Math.max(2, rawMax - rawMin);
    const yMin = Math.max(0, Math.floor((rawMin - span * 0.15) * 2) / 2);
    const yMax = Math.ceil((rawMax + span * 0.15) * 2) / 2;
    const yRange = Math.max(1, yMax - yMin);

    const wSvgW = 560;
    const wSvgH = 200;
    const wPadL = 44;
    const wPadR = 12;
    const wPadT = 14;
    const wPadB = 30;
    const wPlotW = wSvgW - wPadL - wPadR;
    const wPlotH = wSvgH - wPadT - wPadB;
    const xAt = (i: number) =>
      dates.length <= 1 ? wPadL + wPlotW / 2 : wPadL + (i / (dates.length - 1)) * wPlotW;
    const yAt = (v: number) => wPadT + wPlotH - ((v - yMin) / yRange) * wPlotH;

    const linePath = points
      .map((p, i) => (p.kg !== null ? `${xAt(i).toFixed(1)},${yAt(p.kg).toFixed(1)}` : null))
      .filter((s): s is string => s !== null);
    const avgSegments: string[] = [];
    let current = '';
    points.forEach((p, i) => {
      if (p.avg7 !== null) {
        const cmd = current ? 'L' : 'M';
        current += `${cmd} ${xAt(i).toFixed(1)} ${yAt(p.avg7).toFixed(1)} `;
      } else if (current) {
        avgSegments.push(current.trim());
        current = '';
      }
    });
    if (current) avgSegments.push(current.trim());

    const recentInWindow = entries
      .filter((w) => w.date >= dates[0] && w.date <= today)
      .sort((a, b) => b.date.localeCompare(a.date));

    const latest = entries.length ? entries[entries.length - 1] : null;
    const latestAvg7 = points.length ? points[points.length - 1].avg7 : null;

    return {
      points,
      recordedCount: recorded.length,
      recentInWindow,
      latest,
      latestAvg7,
      yMin,
      yMax,
      wSvgW,
      wSvgH,
      wPadL,
      wPadR,
      wPadT,
      wPadB,
      xAt,
      yAt,
      linePoints: linePath.join(' '),
      avgSegments,
    };
  }, [allWeights, today, weightWindow]);

  const sortedTargets = useMemo(
    () =>
      [...(allTargets ?? [])].sort((a, b) =>
        b.effectiveFrom.localeCompare(a.effectiveFrom)
      ),
    [allTargets]
  );

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
      {/* Kolom Kiri: Grafik Riwayat + Rata-rata + Aplikasi */}
      <section className="md:col-span-7 flex flex-col gap-5">
        <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-neutral-950 dark:border-neutral-200 pb-3">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-neutral-950 dark:text-neutral-50 leading-none">
                Riwayat Kalori
              </h1>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 tabular-nums">
                {allLogs?.length ?? 0} catatan · {favoriteCount ?? 0} favorit · {importCount ?? 0} riwayat impor
              </p>
            </div>

            <div className="grid grid-cols-2 border border-neutral-950 dark:border-neutral-300 shrink-0">
              {([7, 30] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    setDaysWindow(w);
                    setSelectedDay(null);
                  }}
                  className={`min-h-[44px] px-4 text-xs font-bold whitespace-nowrap ${
                    daysWindow === w
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  {w} hari
                </button>
              ))}
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto block"
              role="img"
              aria-label={`Grafik kalori ${daysWindow} hari terakhir`}
            >
              {/* Grid Y */}
              {[0, 0.5, 1].map((frac) => {
                const val = chartData.yMax * frac;
                const y = yScale(val);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      x2={svgW - padR}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className="text-neutral-200 dark:text-neutral-800"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 6}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-neutral-500 dark:fill-neutral-400 text-[10px] tabular-nums"
                    >
                      {fmtKcal(val)}
                    </text>
                  </g>
                );
              })}

              {/* Bars */}
              {chartData.points.map((pt, i) => {
                const x = padL + i * barStep + (barStep - barW) / 2;
                const barH = pt.hasLog ? Math.max(3, (pt.macros.kcal / chartData.yMax) * plotH) : 0;
                const y = padT + plotH - barH;
                const isSelected = selectedDay === pt.date;
                const over = pt.target !== null && pt.macros.kcal > pt.target;
                const showTick =
                  daysWindow === 7 || i === 0 || i === chartData.points.length - 1 || i % 7 === 0;
                return (
                  <g
                    key={pt.date}
                    onClick={() => setSelectedDay(pt.date)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={padL + i * barStep}
                      y={padT}
                      width={barStep}
                      height={plotH + padB}
                      fill="transparent"
                    />
                    {pt.hasLog ? (
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        className={
                          over
                            ? 'fill-neutral-950 dark:fill-neutral-100'
                            : 'fill-[#15803d] dark:fill-[#22c55e]'
                        }
                        stroke={isSelected ? 'currentColor' : 'none'}
                        strokeWidth={isSelected ? 2 : 0}
                      />
                    ) : (
                      <line
                        x1={x}
                        x2={x + barW}
                        y1={padT + plotH - 1}
                        y2={padT + plotH - 1}
                        stroke="currentColor"
                        className="text-neutral-300 dark:text-neutral-700"
                        strokeWidth="2"
                      />
                    )}
                    {showTick && (
                      <text
                        x={x + barW / 2}
                        y={svgH - 10}
                        textAnchor="middle"
                        className={`text-[10px] tabular-nums ${
                          isSelected
                            ? 'fill-neutral-950 dark:fill-neutral-50 font-bold'
                            : 'fill-neutral-500 dark:fill-neutral-400'
                        }`}
                      >
                        {pt.date.slice(8)}/{pt.date.slice(5, 7)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Garis target */}
              {targetStepPath && (
                <path
                  d={targetStepPath}
                  fill="none"
                  stroke="currentColor"
                  className="text-neutral-950 dark:text-neutral-100"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                />
              )}
            </svg>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 bg-[#15803d] dark:bg-[#22c55e]" />
              Sesuai target
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 bg-neutral-950 dark:bg-neutral-100" />
              Melebihi target
            </span>
            {targetStepPath && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-2 border-dashed border-neutral-950 dark:border-neutral-100" />
                Garis target
              </span>
            )}
          </div>

          {activePoint && (
            <div className="border border-neutral-950 dark:border-neutral-300 bg-neutral-50 dark:bg-[#0d110f] p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="tabular-nums">
                <div className="text-sm font-black text-neutral-950 dark:text-neutral-100">
                  {fmtDateShort(activePoint.date)} ·{' '}
                  {activePoint.hasLog
                    ? `${fmtKcal(activePoint.macros.kcal)} kkal`
                    : 'Tidak ada catatan'}
                </div>
                {activePoint.hasLog && (
                  <div className="text-xs text-neutral-600 dark:text-neutral-400">
                    P {fmtGram(activePoint.macros.p)} g · K{' '}
                    {fmtGram(activePoint.macros.c)} g · L{' '}
                    {fmtGram(activePoint.macros.f)} g
                    {activePoint.target !== null
                      ? ` · Target ${fmtKcal(activePoint.target)} kkal`
                      : ''}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onOpenDate(activePoint.date)}
                className="min-h-[44px] px-3 border border-neutral-950 dark:border-neutral-300 text-xs font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-200 dark:hover:bg-neutral-800 whitespace-nowrap"
              >
                Buka tanggal ini
              </button>
            </div>
          )}

          {/* Rata-rata hanya dari hari tercatat */}
          <div className="border-t-2 border-neutral-950 dark:border-neutral-200 pt-3">
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <h2 className="text-sm font-black text-neutral-950 dark:text-neutral-50">
                Rata-rata Harian ({daysWindow} hari)
              </h2>
              <span className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
                Dari {chartData.loggedCount} hari tercatat
              </span>
            </div>
            {chartData.avgMacros ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400">Kalori</div>
                  <div className="text-xl font-black text-neutral-950 dark:text-neutral-50">
                    {fmtKcal(chartData.avgMacros.kcal)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400">Protein</div>
                  <div className="text-xl font-black text-neutral-950 dark:text-neutral-50">
                    {fmtGram(chartData.avgMacros.p)} g
                  </div>
                </div>
                <div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400">Karbo</div>
                  <div className="text-xl font-black text-neutral-950 dark:text-neutral-50">
                    {fmtGram(chartData.avgMacros.c)} g
                  </div>
                </div>
                <div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400">Lemak</div>
                  <div className="text-xl font-black text-neutral-950 dark:text-neutral-50">
                    {fmtGram(chartData.avgMacros.f)} g
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Belum ada hari dengan catatan dalam {daysWindow} hari terakhir.
              </p>
            )}
          </div>
        </div>

        {/* Berat Badan */}
        <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-neutral-950 dark:border-neutral-200 pb-3">
            <div>
              <h2 className="text-xl font-black tracking-tight text-neutral-950 dark:text-neutral-50 leading-none">
                Berat Badan
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 tabular-nums">
                {weightChart.latest
                  ? `Terakhir ${fmtGram(weightChart.latest.kg)} kg (${fmtDateShort(weightChart.latest.date)})`
                  : 'Belum ada catatan berat badan'}
                {weightChart.latestAvg7 !== null
                  ? ` · Rata-rata 7h ${fmtGram(weightChart.latestAvg7)} kg`
                  : ''}
              </p>
            </div>
            <div className="grid grid-cols-2 border border-neutral-950 dark:border-neutral-300 shrink-0">
              {([30, 90] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWeightWindow(w)}
                  className={`min-h-[44px] px-3 text-xs font-bold whitespace-nowrap ${
                    weightWindow === w
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  {w} hari
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveWeight} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-5">
              <label
                htmlFor="weight-date"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Tanggal
              </label>
              <input
                id="weight-date"
                type="date"
                value={weightDate}
                onChange={(e) => setWeightDate(e.target.value)}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <div className="sm:col-span-4">
              <label
                htmlFor="weight-kg"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Berat (kg)
              </label>
              <input
                id="weight-kg"
                type="text"
                inputMode="decimal"
                placeholder="20–400"
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <button
              type="submit"
              className="sm:col-span-3 min-h-[44px] px-3 bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold whitespace-nowrap"
            >
              Simpan
            </button>
          </form>

          {weightErr && (
            <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
              {weightErr}
            </p>
          )}
          {weightMsg && (
            <p className="text-xs font-bold text-[#15803d] dark:text-[#22c55e]" role="status">
              {weightMsg}
            </p>
          )}

          {weightChart.recordedCount > 0 ? (
            <>
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${weightChart.wSvgW} ${weightChart.wSvgH}`}
                  className="w-full h-auto block"
                  role="img"
                  aria-label={`Grafik berat badan ${weightWindow} hari terakhir`}
                >
                  {[0, 0.5, 1].map((frac) => {
                    const val = weightChart.yMin + (weightChart.yMax - weightChart.yMin) * frac;
                    const y = weightChart.yAt(val);
                    return (
                      <g key={frac}>
                        <line
                          x1={weightChart.wPadL}
                          x2={weightChart.wSvgW - weightChart.wPadR}
                          y1={y}
                          y2={y}
                          stroke="currentColor"
                          className="text-neutral-200 dark:text-neutral-800"
                          strokeWidth="1"
                        />
                        <text
                          x={weightChart.wPadL - 6}
                          y={y + 4}
                          textAnchor="end"
                          className="fill-neutral-500 dark:fill-neutral-400 text-[10px] tabular-nums"
                        >
                          {fmtGram(val)}
                        </text>
                      </g>
                    );
                  })}

                  {weightChart.linePoints && (
                    <polyline
                      fill="none"
                      stroke="currentColor"
                      className="text-neutral-400 dark:text-neutral-600"
                      strokeWidth="1.5"
                      points={weightChart.linePoints}
                    />
                  )}

                  {weightChart.avgSegments.map((d, idx) => (
                    <path
                      key={idx}
                      d={d}
                      fill="none"
                      stroke="currentColor"
                      className="text-[#15803d] dark:text-[#22c55e]"
                      strokeWidth="2.5"
                    />
                  ))}

                  {weightChart.points.map((pt, i) => {
                    const showTick =
                      i === 0 ||
                      i === weightChart.points.length - 1 ||
                      (weightWindow === 30 ? i % 7 === 0 : i % 15 === 0);
                    return (
                      <g key={pt.date}>
                        {pt.kg !== null && (
                          <circle
                            cx={weightChart.xAt(i)}
                            cy={weightChart.yAt(pt.kg)}
                            r="3.5"
                            className="fill-neutral-950 dark:fill-neutral-100"
                          >
                            <title>{`${pt.date}: ${fmtGram(pt.kg)} kg`}</title>
                          </circle>
                        )}
                        {showTick && (
                          <text
                            x={weightChart.xAt(i)}
                            y={weightChart.wSvgH - 8}
                            textAnchor="middle"
                            className="fill-neutral-500 dark:fill-neutral-400 text-[10px] tabular-nums"
                          >
                            {pt.date.slice(8)}/{pt.date.slice(5, 7)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-neutral-950 dark:bg-neutral-100" />
                  Berat harian
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-4 border-t-[3px] border-[#15803d] dark:border-[#22c55e]" />
                  Rata-rata 7 hari
                </span>
              </div>
            </>
          ) : (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Belum ada data berat badan dalam {weightWindow} hari terakhir.
            </p>
          )}

          {weightChart.recentInWindow.length > 0 && (
            <div className="border-t border-neutral-300 dark:border-neutral-700 pt-2">
              <div className="text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                Catatan {weightWindow} hari terakhir
              </div>
              <ul className="max-h-52 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800 text-xs tabular-nums">
                {weightChart.recentInWindow.map((w) => (
                  <li key={w.date} className="flex items-center justify-between gap-2 py-1">
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {fmtDateShort(w.date)} ({w.date})
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-neutral-950 dark:text-neutral-100">
                        {fmtGram(w.kg)} kg
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteWeight(w.date)}
                        aria-label={`Hapus berat badan ${w.date}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-100"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Backup & Restore */}
        <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-4">
          <div className="border-b-2 border-neutral-950 dark:border-neutral-200 pb-2">
            <h2 className="text-lg font-black text-neutral-950 dark:text-neutral-50">
              Backup & Restore
            </h2>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
              Semua data tersimpan lokal di browser ini. Simpan file backup secara berkala.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleExport}
              className="min-h-[48px] px-4 border-2 border-neutral-950 dark:border-neutral-200 text-sm font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Export JSON
            </button>

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="min-h-[48px] px-4 border-2 border-neutral-950 dark:border-neutral-200 text-sm font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              Pilih file backup
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              onChange={handleSelectRestoreFile}
              className="sr-only"
            />
          </div>

          {backupMsg && (
            <p className="text-sm font-bold text-[#15803d] dark:text-[#22c55e]" role="status">
              {backupMsg}
            </p>
          )}
          {backupErr && (
            <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
              {backupErr}
            </p>
          )}

          {restorePreview && (
            <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-neutral-50 dark:bg-[#0d110f] p-4 flex flex-col gap-3">
              <div>
                <div className="text-sm font-black text-neutral-950 dark:text-neutral-100">
                  Konfirmasi Restore: {restorePreview.fileName}
                </div>
                <p className="text-xs text-neutral-700 dark:text-neutral-300 mt-1 tabular-nums">
                  Versi {restorePreview.schemaVersion} · {restorePreview.foodLogs} catatan makanan · {restorePreview.dailyTargets} target · {restorePreview.importHistory} riwayat impor
                  {restorePreview.schemaVersion === 2 ||
                  restorePreview.schemaVersion === 3 ||
                  restorePreview.schemaVersion === 4
                    ? ` · ${restorePreview.favorites} favorit`
                    : ''}
                  {restorePreview.schemaVersion === 4
                    ? ` · ${restorePreview.weights} berat badan`
                    : ''}
                </p>
              </div>

              <div className="grid grid-cols-2 border border-neutral-950 dark:border-neutral-300">
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  className={`min-h-[44px] text-sm font-bold ${
                    restoreMode === 'merge'
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  Gabung
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreMode('replace')}
                  className={`min-h-[44px] text-sm font-bold ${
                    restoreMode === 'replace'
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  Ganti semua
                </button>
              </div>

              {restoreMode === 'replace' && (
                <div className="flex items-start gap-2 text-xs font-bold text-neutral-950 dark:text-neutral-100">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Perhatian: semua data saat ini di perangkat akan dihapus dan diganti dengan isi file backup.
                  </span>
                </div>
              )}

              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setRestorePreview(null)}
                  className="min-h-[44px] px-4 border border-neutral-400 dark:border-neutral-600 text-sm font-bold text-neutral-900 dark:text-neutral-100"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={handleConfirmRestore}
                  className={`min-h-[44px] px-5 text-sm font-bold disabled:opacity-50 ${
                    restoreMode === 'replace'
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'bg-[#15803d] hover:bg-[#166534] text-white'
                  }`}
                >
                  {restoring
                    ? 'Memproses...'
                    : restoreMode === 'replace'
                    ? 'Ya, ganti semua'
                    : 'Konfirmasi gabung'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Tampilan & Instalasi */}
        <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-neutral-950 dark:text-neutral-50">
              Tampilan & Aplikasi
            </h2>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Mode {theme === 'dark' ? 'gelap' : 'terang'} aktif
              {isInstalled ? ' · Terpasang sebagai aplikasi' : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              className="min-h-[44px] px-4 border border-neutral-950 dark:border-neutral-300 text-sm font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-2"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4" />
                  Mode Terang
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4" />
                  Mode Gelap
                </>
              )}
            </button>

            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-[44px] px-4 bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold flex items-center gap-2"
              >
                <Smartphone className="w-4 h-4" />
                Pasang Aplikasi
              </button>
            )}

            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="min-h-[44px] px-4 border border-[#15803d] dark:border-[#22c55e] text-[#15803d] dark:text-[#22c55e] text-sm font-bold flex items-center gap-2"
              >
                <Smartphone className="w-4 h-4" />
                Pasang di iOS
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Kolom Kanan: Target Harian + Kalkulator TDEE */}
      <section className="md:col-span-5 flex flex-col gap-5">
        <form
          onSubmit={handleSaveTarget}
          className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-3"
        >
          <div className="border-b-4 border-neutral-950 dark:border-neutral-200 pb-2">
            <h2 className="text-xl font-black text-neutral-950 dark:text-neutral-50">
              Target Harian
            </h2>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5 tabular-nums">
              Disimpan berlaku mulai hari ini ({today}).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="t-kcal"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Kalori (kkal)
              </label>
              <input
                id="t-kcal"
                type="text"
                inputMode="decimal"
                value={targetKcal}
                onChange={(e) => setTargetKcal(e.target.value)}
                placeholder="2000"
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <div>
              <label
                htmlFor="t-p"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Protein (g)
              </label>
              <input
                id="t-p"
                type="text"
                inputMode="decimal"
                value={targetP}
                onChange={(e) => setTargetP(e.target.value)}
                placeholder="120"
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <div>
              <label
                htmlFor="t-c"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Karbohidrat (g)
              </label>
              <input
                id="t-c"
                type="text"
                inputMode="decimal"
                value={targetC}
                onChange={(e) => setTargetC(e.target.value)}
                placeholder="220"
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <div>
              <label
                htmlFor="t-f"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Lemak (g)
              </label>
              <input
                id="t-f"
                type="text"
                inputMode="decimal"
                value={targetF}
                onChange={(e) => setTargetF(e.target.value)}
                placeholder="65"
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
          </div>

          {targetErr && (
            <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
              {targetErr}
            </p>
          )}
          {targetMsg && (
            <p className="text-xs font-bold text-[#15803d] dark:text-[#22c55e]" role="status">
              {targetMsg}
            </p>
          )}

          <button
            type="submit"
            className="w-full min-h-[48px] bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold"
          >
            Simpan target
          </button>

          {sortedTargets.length > 0 && (
            <div className="pt-2 border-t border-neutral-300 dark:border-neutral-700">
              <div className="text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5">
                Riwayat target
              </div>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800 text-xs tabular-nums">
                {sortedTargets.slice(0, 5).map((t) => (
                  <li key={t.effectiveFrom} className="py-1.5 flex justify-between gap-2">
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {t.effectiveFrom}
                    </span>
                    <span className="font-bold text-neutral-950 dark:text-neutral-100">
                      {fmtKcal(t.kcal)} kkal · P{t.proteinG} K{t.carbsG} L{t.fatG}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>

        {/* Kalkulator TDEE */}
        <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-3">
          <div className="border-b-2 border-neutral-950 dark:border-neutral-200 pb-2">
            <h2 className="text-lg font-black text-neutral-950 dark:text-neutral-50">
              Kalkulator TDEE
            </h2>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Perkiraan kebutuhan energi harian (Mifflin-St Jeor).
            </p>
          </div>

          <div className="grid grid-cols-2 border border-neutral-950 dark:border-neutral-300">
            {(['pria', 'wanita'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSex(s)}
                className={`min-h-[44px] text-sm font-bold ${
                  sex === s
                    ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                    : 'text-neutral-800 dark:text-neutral-200'
                }`}
              >
                {s === 'pria' ? 'Pria' : 'Wanita'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="tdee-kg"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Berat (kg)
              </label>
              <input
                id="tdee-kg"
                type="text"
                inputMode="decimal"
                value={kg}
                onChange={(e) => setKg(e.target.value)}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <div>
              <label
                htmlFor="tdee-cm"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Tinggi (cm)
              </label>
              <input
                id="tdee-cm"
                type="text"
                inputMode="decimal"
                value={cm}
                onChange={(e) => setCm(e.target.value)}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <div>
              <label
                htmlFor="tdee-age"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Usia (th)
              </label>
              <input
                id="tdee-age"
                type="text"
                inputMode="numeric"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="tdee-act"
              className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
            >
              Tingkat aktivitas
            </label>
            <select
              id="tdee-act"
              value={activity}
              onChange={(e) => setActivity(Number(e.target.value))}
              className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
            >
              {ACTIVITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {calculatedTdee !== null && (
            <div className="border-t-2 border-neutral-950 dark:border-neutral-200 pt-3 flex flex-col gap-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                  Estimasi TDEE
                </span>
                <span className="text-3xl font-black tabular-nums text-[#15803d] dark:text-[#22c55e]">
                  {fmtKcal(calculatedTdee)} kkal
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => applyTdeeToForm(-400)}
                  className="min-h-[44px] border border-neutral-950 dark:border-neutral-300 text-xs font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  Defisit (-400)
                </button>
                <button
                  type="button"
                  onClick={() => applyTdeeToForm(0)}
                  className="min-h-[44px] border border-neutral-950 dark:border-neutral-300 text-xs font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  Tetap
                </button>
                <button
                  type="button"
                  onClick={() => applyTdeeToForm(300)}
                  className="min-h-[44px] border border-neutral-950 dark:border-neutral-300 text-xs font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  Surplus (+300)
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#151b18] border-2 border-neutral-950 dark:border-neutral-200 p-5 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-black text-neutral-950 dark:text-neutral-50">
              Pasang di iPhone / iPad
            </h3>
            <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
              1. Ketuk ikon <strong>Bagikan</strong> di bilah Safari.<br />
              2. Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="min-h-[44px] w-full bg-[#15803d] text-white text-sm font-bold"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
