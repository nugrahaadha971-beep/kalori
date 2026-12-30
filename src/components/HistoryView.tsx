import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Download,
  Moon,
  Smartphone,
  Sun,
  Upload,
} from 'lucide-react';
import { db } from '../db';
import { localDate, nutrition, targetFor, tdee, total } from '../lib';
import { exportBackup, restoreBackup } from '../repo';
import type { Macro } from '../types';
import { dateRangeEndingAt, fmtDateShort, fmtGram, fmtKcal } from '../ui';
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
  schemaVersion: 1 | 2;
  foodLogs: number;
  dailyTargets: number;
  importHistory: number;
  favorites: number;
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

  const [daysWindow, setDaysWindow] = useState<7 | 30>(7);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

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
        (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2)
      ) {
        setBackupErr('File bukan backup Pencatat Kalori versi 1 atau 2 yang valid.');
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
      setBackupErr(
        err instanceof Error
          ? `Restore dibatalkan (database tidak diubah): ${err.message}`
          : 'Format backup tidak valid. Database tidak diubah.'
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
                  {restorePreview.schemaVersion === 2
                    ? ` · ${restorePreview.favorites} favorit`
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
