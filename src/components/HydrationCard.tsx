import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Droplets, Pencil, Plus, Trash2, X } from 'lucide-react';
import { db } from '../db';
import {
  WATER_DEFAULT_TARGET_ML,
  WATER_MAX_ML,
  WATER_MAX_TARGET_ML,
  WATER_MIN_ML,
  WATER_MIN_TARGET_ML,
  normalizeWaterTarget,
  totalHydrationMl,
  waterFromLog,
} from '../lib';
import {
  WATER_TARGET_SETTING_KEY,
  addWater,
  deleteWater,
  saveWaterTarget,
} from '../repo';
import type { FoodLog, WaterEntry } from '../types';
import { fmtKcal } from '../ui';
import { useBackClose } from '../useBackStack';

interface HydrationCardProps {
  selectedDate: string;
  logs: FoodLog[];
  onWaterDeleted: (entry: WaterEntry) => void;
}

function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function HydrationCard({
  selectedDate,
  logs,
  onWaterDeleted,
}: HydrationCardProps) {
  const waters = useLiveQuery(
    () => db.waters.where('date').equals(selectedDate).sortBy('createdAt'),
    [selectedDate]
  );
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

  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [targetOpen, setTargetOpen] = useState(false);
  const [targetInput, setTargetInput] = useState(String(WATER_DEFAULT_TARGET_ML));
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useBackClose(targetOpen, () => setTargetOpen(false));

  useEffect(() => {
    setTargetInput(String(targetMl));
  }, [targetMl]);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 3500);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  const manualWaters = waters ?? [];
  const manualMl = useMemo(
    () => manualWaters.reduce((s, w) => s + w.ml, 0),
    [manualWaters]
  );
  const foodMl = useMemo(
    () => logs.reduce((s, l) => s + waterFromLog(l), 0),
    [logs]
  );
  const totalMl = useMemo(
    () => totalHydrationMl(manualWaters, logs),
    [manualWaters, logs]
  );
  const pct = targetMl > 0 ? Math.min(100, Math.max(0, (totalMl / targetMl) * 100)) : 0;
  const rawPct = targetMl > 0 ? Math.round((totalMl / targetMl) * 100) : 0;

  const handleQuickAdd = async (ml: number) => {
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      await addWater(ml, selectedDate);
      setStatusMsg(`+${fmtKcal(ml)} ml ditambahkan.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah air.');
    } finally {
      setBusy(false);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const val = Number(customInput.trim().replace(',', '.'));
    if (!Number.isFinite(val) || val < WATER_MIN_ML || val > WATER_MAX_ML) {
      setErrorMsg(`Jumlah air harus antara ${WATER_MIN_ML} sampai ${fmtKcal(WATER_MAX_ML)} ml.`);
      return;
    }
    setBusy(true);
    try {
      const added = Math.round(val);
      await addWater(added, selectedDate);
      setCustomInput('');
      setCustomOpen(false);
      setStatusMsg(`+${fmtKcal(added)} ml ditambahkan.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah air.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const val = Number(targetInput.trim().replace(',', '.'));
    if (!Number.isFinite(val) || val < WATER_MIN_TARGET_ML || val > WATER_MAX_TARGET_ML) {
      setErrorMsg(
        `Target hidrasi harus antara ${fmtKcal(WATER_MIN_TARGET_ML)} sampai ${fmtKcal(WATER_MAX_TARGET_ML)} ml.`
      );
      return;
    }
    try {
      await saveWaterTarget(val);
      setTargetOpen(false);
      setStatusMsg(`Target hidrasi diubah ke ${fmtKcal(Math.round(val))} ml.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan target hidrasi.');
    }
  };

  const handleDelete = async (entry: WaterEntry) => {
    setErrorMsg(null);
    await deleteWater(entry.id);
    onWaterDeleted(entry);
  };

  return (
    <section
      className="md:col-span-12 pk-card p-3.5 flex flex-col gap-2.5"
      aria-label="Hidrasi harian"
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
            <Droplets className="w-4 h-4" />
          </div>
          <h2 className="text-base font-extrabold tracking-tight pk-text truncate">
            Hidrasi
          </h2>
        </div>

        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setTargetInput(String(targetMl));
            setTargetOpen(true);
          }}
          className="min-h-[44px] -my-1.5 inline-flex items-center gap-1.5 rounded-full px-3 text-xs font-bold bg-sky-500/15 border border-sky-500/30 text-sky-800 dark:text-sky-200 tabular-nums hover:bg-sky-500/20 transition-colors whitespace-nowrap shrink-0"
          aria-label="Ubah target hidrasi"
        >
          <span>{rawPct}%</span>
          <Pencil className="w-3 h-3 shrink-0" />
        </button>
      </div>

      <div className="flex items-baseline justify-between gap-2 tabular-nums min-w-0">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-2xl font-extrabold tracking-tight pk-text truncate">
            {fmtKcal(totalMl)}
          </span>
          <span className="text-sm font-bold pk-text-muted whitespace-nowrap shrink-0">
            / {fmtKcal(targetMl)} ml
          </span>
        </div>
        <span
          className={`text-xs shrink-0 whitespace-nowrap ${
            totalMl >= targetMl ? 'font-bold text-sky-700 dark:text-sky-300' : 'pk-text-muted'
          }`}
        >
          {totalMl >= targetMl
            ? 'Target tercapai'
            : `Sisa ${fmtKcal(Math.max(0, targetMl - totalMl))} ml`}
        </span>
      </div>

      <div
        className="w-full h-2.5 rounded-full pk-track overflow-hidden"
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progres hidrasi"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      {(manualMl > 0 || foodMl > 0) && (
        <p className="text-xs pk-text-muted tabular-nums">
          Air manual {fmtKcal(manualMl)} ml
          {foodMl > 0 ? ` · Minuman/kuah ${fmtKcal(foodMl)} ml` : ''}
        </p>
      )}

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleQuickAdd(250)}
          className="min-h-[44px] px-2 rounded-xl pk-btn-ghost text-xs sm:text-sm font-bold tabular-nums flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
          250 ml
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleQuickAdd(500)}
          className="min-h-[44px] px-2 rounded-xl pk-btn-ghost text-xs sm:text-sm font-bold tabular-nums flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
          500 ml
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setErrorMsg(null);
            setCustomOpen((prev) => !prev);
          }}
          aria-expanded={customOpen}
          className={`min-h-[44px] px-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
            customOpen ? 'pk-btn-primary' : 'pk-btn-ghost'
          }`}
        >
          Jumlah lain
        </button>
      </div>

      {customOpen && (
        <form onSubmit={handleCustomSubmit} className="flex items-end gap-2 pt-1">
          <div className="flex-1 min-w-0">
            <label
              htmlFor="water-custom-ml"
              className="block text-xs font-semibold pk-text-secondary mb-1"
            >
              Jumlah air ({WATER_MIN_ML}–{fmtKcal(WATER_MAX_ML)} ml)
            </label>
            <input
              id="water-custom-ml"
              type="text"
              inputMode="numeric"
              placeholder="Mis. 330"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm font-bold tabular-nums focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] px-4 rounded-xl pk-btn-primary text-sm font-bold whitespace-nowrap disabled:opacity-50"
          >
            Tambah
          </button>
        </form>
      )}

      {errorMsg && (
        <p className="text-xs font-bold pk-danger-text" role="alert">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p className="text-xs font-bold text-sky-700 dark:text-sky-300" role="status">
          {statusMsg}
        </p>
      )}

      {manualWaters.length > 0 && (
        <ul className="divide-y pk-divider border-t pk-divider pt-1 max-h-48 overflow-y-auto">
          {[...manualWaters].reverse().map((w) => (
            <li
              key={w.id}
              className="py-1.5 flex items-center justify-between gap-2 text-xs tabular-nums"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="pk-text-muted">{formatClock(w.createdAt)}</span>
                <span className="font-bold text-sm pk-text">{fmtKcal(w.ml)} ml</span>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(w)}
                aria-label={`Hapus catatan air ${w.ml} ml`}
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-text-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {targetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ubah target hidrasi"
          onClick={() => setTargetOpen(false)}
        >
          <form
            onSubmit={handleSaveTarget}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm pk-modal rounded-t-3xl sm:rounded-2xl p-5 pb-safe flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2 border-b pk-divider pb-3">
              <h3 className="text-lg font-extrabold tracking-tight pk-text">
                Target Hidrasi Harian
              </h3>
              <button
                type="button"
                onClick={() => setTargetOpen(false)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label
                htmlFor="water-target-modal-ml"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Target ({fmtKcal(WATER_MIN_TARGET_ML)}–{fmtKcal(WATER_MAX_TARGET_ML)} ml)
              </label>
              <input
                id="water-target-modal-ml"
                type="text"
                inputMode="numeric"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                className="w-full min-h-[48px] rounded-xl pk-input px-3 text-lg font-bold tabular-nums focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t pk-divider">
              <button
                type="button"
                onClick={() => setTargetOpen(false)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl pk-btn-primary text-sm font-bold"
              >
                Simpan target
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
