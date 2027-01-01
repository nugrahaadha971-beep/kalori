import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Trash2, X } from 'lucide-react';
import { db } from '../db';
import {
  FAST_MAX_HOURS,
  FAST_PLAN_OPTIONS,
  combineLocalDateAndTime,
  fastHoursToMs,
  formatDurationHm,
  formatFastDateLabel,
  formatLocalTime,
  formatPlanLabel,
  resolveFastHours,
  splitFastHours,
  summarizeFasts30Days,
  toFastHoursDecimal,
  toLocalDateInput,
  toLocalTimeInput,
  validateCustomHoursMinutes,
  validateFastRange,
} from '../fasting';
import { deleteFast, updateFast } from '../repo';
import type { FastEntry, FastPlan } from '../types';
import { useBackClose } from '../useBackStack';

interface EditFastState {
  fast: FastEntry;
  plan: FastPlan;
  customHours: string;
  customMinutes: string;
  startDate: string;
  startTime: string;
  keepActive: boolean;
  endDate: string;
  endTime: string;
  error: string | null;
}

export function FastingHistorySection() {
  const allFasts = useLiveQuery(() => db.fasts.toArray(), []);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [editing, setEditing] = useState<EditFastState | null>(null);
  const [deleting, setDeleting] = useState<FastEntry | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useBackClose(editing !== null, () => setEditing(null));
  useBackClose(deleting !== null, () => setDeleting(null));

  const hasActive = useMemo(
    () => (allFasts ?? []).some((f) => f.endedAt === null),
    [allFasts]
  );

  useEffect(() => {
    if (!hasActive) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [hasActive]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => {
      if (document.visibilityState === 'visible') setNowTick(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  const summary = useMemo(
    () => summarizeFasts30Days(allFasts ?? [], nowTick),
    [allFasts, nowTick]
  );

  const openEdit = (fast: FastEntry) => {
    const endRef = fast.endedAt ?? Date.now();
    const split = splitFastHours(fast.fastHours);
    setEditing({
      fast,
      plan: fast.plan,
      customHours: String(split.hours),
      customMinutes: String(split.minutes),
      startDate: toLocalDateInput(fast.startedAt),
      startTime: toLocalTimeInput(fast.startedAt),
      keepActive: fast.endedAt === null,
      endDate: toLocalDateInput(endRef),
      endTime: toLocalTimeInput(endRef),
      error: null,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || saving) return;

    const startMs = combineLocalDateAndTime(editing.startDate, editing.startTime);
    if (startMs === null) {
      setEditing((prev) => (prev ? { ...prev, error: 'Tanggal atau jam mulai tidak valid.' } : null));
      return;
    }

    let endMs: number | null = null;
    if (!editing.keepActive) {
      endMs = combineLocalDateAndTime(editing.endDate, editing.endTime);
      if (endMs === null) {
        setEditing((prev) => (prev ? { ...prev, error: 'Tanggal atau jam akhir tidak valid.' } : null));
        return;
      }
    }

    const hRaw = editing.customHours.trim();
    const mRaw = editing.customMinutes.trim();
    const customH = /^\d+$/.test(hRaw) ? Number(hRaw) : NaN;
    const customM = mRaw === '' ? 0 : /^\d+$/.test(mRaw) ? Number(mRaw) : NaN;
    if (editing.plan === 'custom') {
      const customErr = validateCustomHoursMinutes(customH, customM);
      if (customErr) {
        setEditing((prev) => (prev ? { ...prev, error: customErr } : null));
        return;
      }
    }

    const rangeErr = validateFastRange(startMs, endMs, {
      maxNow: endMs === null ? Date.now() : undefined,
    });
    if (rangeErr) {
      setEditing((prev) => (prev ? { ...prev, error: rangeErr } : null));
      return;
    }

    setSaving(true);
    try {
      const nextHours =
        editing.plan === 'custom'
          ? toFastHoursDecimal(customH, customM)
          : resolveFastHours(editing.plan);
      await updateFast(editing.fast.id, {
        startedAt: startMs,
        endedAt: endMs,
        plan: editing.plan,
        fastHours: nextHours,
      });
      setEditing(null);
      setStatusMsg('Catatan puasa diperbarui.');
    } catch (err) {
      setEditing((prev) =>
        prev
          ? { ...prev, error: err instanceof Error ? err.message : 'Gagal memperbarui puasa.' }
          : null
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting || saving) return;
    setSaving(true);
    try {
      await deleteFast(deleting.id);
      setDeleting(null);
      setStatusMsg('Catatan puasa dihapus.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pk-card rounded-2xl p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pk-divider pb-3">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight pk-text">
            Riwayat Puasa (30 Hari)
          </h2>
          <p className="text-xs pk-text-muted tabular-nums mt-0.5">
            {summary.completedCount} selesai · {summary.targetReachedCount} mencapai target
          </p>
        </div>
        <div className="text-right tabular-nums">
          <div className="text-xs pk-text-muted">Rata-rata durasi</div>
          <div className="text-base font-extrabold pk-accent-text">
            {summary.avgDurationMs !== null ? formatDurationHm(summary.avgDurationMs) : '—'}
          </div>
        </div>
      </div>

      {statusMsg && (
        <p className="text-xs font-bold pk-accent-text" role="status">
          {statusMsg}
        </p>
      )}

      {summary.recent.length === 0 ? (
        <p className="text-sm pk-text-muted py-1">
          Belum ada catatan puasa dalam 30 hari terakhir.
        </p>
      ) : (
        <ul className="divide-y pk-divider max-h-80 overflow-y-auto">
          {summary.recent.map((fast) => {
            const isActive = fast.endedAt === null;
            const endRef = isActive ? nowTick : fast.endedAt!;
            const durMs = Math.max(0, endRef - fast.startedAt);
            const reached = durMs >= fastHoursToMs(fast.fastHours);
            const startDay = toLocalDateInput(fast.startedAt);
            const endDay = isActive ? null : toLocalDateInput(endRef);
            const clockRange = isActive
              ? `${formatLocalTime(fast.startedAt)} – sekarang`
              : endDay && endDay !== startDay
              ? `${formatLocalTime(fast.startedAt)} – ${formatLocalTime(endRef)} (+hari)`
              : `${formatLocalTime(fast.startedAt)} – ${formatLocalTime(endRef)}`;

            return (
              <li
                key={fast.id}
                className="py-2.5 flex items-start justify-between gap-2 text-xs tabular-nums"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-bold text-sm pk-text">
                      {formatFastDateLabel(fast.startedAt)}
                    </span>
                    <span className="pk-text-muted">{clockRange}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-bold pk-text">
                      {formatDurationHm(durMs)}
                    </span>
                    <span className="pk-text-muted">
                      · {formatPlanLabel(fast.plan, fast.fastHours)}
                    </span>
                    <span
                      className={`font-bold ${
                        reached
                          ? 'pk-accent-text'
                          : 'pk-text-muted'
                      }`}
                    >
                      ·{' '}
                      {isActive
                        ? reached
                          ? 'Berjalan (Target tercapai)'
                          : 'Sedang berjalan'
                        : reached
                        ? 'Target tercapai'
                        : 'Belum tercapai'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(fast)}
                    aria-label={`Ubah puasa ${formatFastDateLabel(fast.startedAt)}`}
                    className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(fast)}
                    aria-label={`Hapus puasa ${formatFastDateLabel(fast.startedAt)}`}
                    className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-text-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Modal Ubah Puasa */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ubah catatan puasa"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md pk-modal rounded-t-3xl sm:rounded-2xl p-5 flex flex-col gap-3 pb-safe"
          >
            <div className="flex items-center justify-between gap-2 border-b pk-divider pb-3">
              <h3 className="text-lg font-extrabold tracking-tight pk-text">
                Ubah Catatan Puasa
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-4 gap-1.5">
                {FAST_PLAN_OPTIONS.map((opt) => (
                  <button
                    key={opt.plan}
                    type="button"
                    onClick={() =>
                      setEditing((prev) =>
                        prev ? { ...prev, plan: opt.plan, error: null } : null
                      )
                    }
                    className={`min-h-[44px] px-1 rounded-xl text-xs font-bold leading-tight transition-colors ${
                      editing.plan === opt.plan
                        ? 'pk-btn-primary'
                        : 'pk-btn-ghost'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {editing.plan === 'custom' && (
                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label
                      htmlFor="ef-custom-hours"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Jam (0–23)
                    </label>
                    <input
                      id="ef-custom-hours"
                      type="number"
                      min={0}
                      max={FAST_MAX_HOURS}
                      step={1}
                      inputMode="numeric"
                      value={editing.customHours}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev ? { ...prev, customHours: e.target.value, error: null } : null
                        )
                      }
                      className="w-20 min-h-[44px] rounded-xl pk-input px-3 text-sm font-bold tabular-nums focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ef-custom-minutes"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Menit (0–59)
                    </label>
                    <input
                      id="ef-custom-minutes"
                      type="number"
                      min={0}
                      max={59}
                      step={1}
                      inputMode="numeric"
                      value={editing.customMinutes}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev ? { ...prev, customMinutes: e.target.value, error: null } : null
                        )
                      }
                      className="w-20 min-h-[44px] rounded-xl pk-input px-3 text-sm font-bold tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="ef-start-date"
                  className="block text-xs font-semibold pk-text-secondary mb-1"
                >
                  Tanggal mulai
                </label>
                <input
                  id="ef-start-date"
                  type="date"
                  value={editing.startDate}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, startDate: e.target.value, error: null } : null
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl pk-input px-2.5 text-sm tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="ef-start-time"
                  className="block text-xs font-semibold pk-text-secondary mb-1"
                >
                  Jam mulai
                </label>
                <input
                  id="ef-start-time"
                  type="time"
                  value={editing.startTime}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, startTime: e.target.value, error: null } : null
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl pk-input px-2.5 text-sm tabular-nums focus:outline-none"
                />
              </div>
            </div>

            {editing.fast.endedAt === null && (
              <label className="flex items-center gap-2 text-xs font-semibold pk-text-secondary min-h-[44px]">
                <input
                  type="checkbox"
                  checked={editing.keepActive}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, keepActive: e.target.checked, error: null } : null
                    )
                  }
                  className="w-4 h-4 accent-emerald-500"
                />
                Biarkan puasa ini tetap berjalan
              </label>
            )}

            {!editing.keepActive && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ef-end-date"
                    className="block text-xs font-semibold pk-text-secondary mb-1"
                  >
                    Tanggal akhir
                  </label>
                  <input
                    id="ef-end-date"
                    type="date"
                    value={editing.endDate}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, endDate: e.target.value, error: null } : null
                      )
                    }
                    className="w-full min-h-[44px] rounded-xl pk-input px-2.5 text-sm tabular-nums focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ef-end-time"
                    className="block text-xs font-semibold pk-text-secondary mb-1"
                  >
                    Jam akhir
                  </label>
                  <input
                    id="ef-end-time"
                    type="time"
                    value={editing.endTime}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, endTime: e.target.value, error: null } : null
                      )
                    }
                    className="w-full min-h-[44px] rounded-xl pk-input px-2.5 text-sm tabular-nums focus:outline-none"
                  />
                </div>
              </div>
            )}

            {editing.error && (
              <p className="text-sm font-bold pk-danger-text" role="alert">
                {editing.error}
              </p>
            )}

            <div className="flex gap-2 justify-end pt-2 border-t pk-divider">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-xl pk-btn-primary text-sm font-bold disabled:opacity-50"
              >
                Simpan perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dialog Konfirmasi Hapus */}
      {deleting && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Hapus catatan puasa"
          onClick={() => setDeleting(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm pk-modal rounded-2xl p-5 flex flex-col gap-3"
          >
            <h3 className="text-lg font-extrabold tracking-tight pk-text">
              Hapus catatan puasa?
            </h3>
            <p className="text-sm pk-text-secondary leading-relaxed tabular-nums">
              Catatan tanggal <strong className="pk-text">{formatFastDateLabel(deleting.startedAt)}</strong> (
              {formatLocalTime(deleting.startedAt)}, {formatPlanLabel(deleting.plan, deleting.fastHours)}) akan dihapus permanen.
            </p>
            <div className="flex gap-2 justify-end pt-2 border-t pk-divider">
              <button
                type="button"
                onClick={() => setDeleting(null)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[44px] px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold disabled:opacity-50"
              >
                Ya, hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
