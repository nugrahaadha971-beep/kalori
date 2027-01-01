import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Clock, Pencil, Play, Square, Timer, X } from 'lucide-react';
import { db } from '../db';
import {
  DEFAULT_FAST_PLAN,
  FAST_MAX_HOURS,
  FAST_PLAN_OPTIONS,
  clampCustomHours,
  combineLocalDateAndTime,
  computeFastStatus,
  fastHoursToMs,
  formatDurationHm,
  formatDurationHms,
  formatEatingWindow,
  formatHoursMinutesCompact,
  formatLocalTime,
  formatPlanLabel,
  normalizePlanSetting,
  resolveFastHours,
  splitFastHours,
  toFastHoursDecimal,
  toLocalDateInput,
  toLocalTimeInput,
  validateCustomHoursMinutes,
  validateFastRange,
} from '../fasting';
import {
  FASTING_PLAN_SETTING_KEY,
  endFast,
  saveFastingPlan,
  startFast,
  updateFast,
} from '../repo';
import type { FastPlan } from '../types';
import { useBackClose } from '../useBackStack';

interface TimeModalState {
  mode: 'start' | 'end';
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  error: string | null;
}

export function FastingCard() {
  const activeFast = useLiveQuery(
    () => db.fasts.filter((f) => f.endedAt === null).first(),
    []
  );
  const planEntry = useLiveQuery(
    () => db.settings.get(FASTING_PLAN_SETTING_KEY),
    []
  );

  const savedPlan = useMemo(
    () => normalizePlanSetting(planEntry?.value),
    [planEntry?.value]
  );

  const [plan, setPlan] = useState<FastPlan>(DEFAULT_FAST_PLAN.plan);
  const [customHoursInput, setCustomHoursInput] = useState<string>(
    String(splitFastHours(DEFAULT_FAST_PLAN.customHours).hours)
  );
  const [customMinutesInput, setCustomMinutesInput] = useState<string>(
    String(splitFastHours(DEFAULT_FAST_PLAN.customHours).minutes)
  );
  const [planHydrated, setPlanHydrated] = useState(false);

  // Sync saved plan from Dexie settings once loaded (and if updated elsewhere)
  useEffect(() => {
    if (planEntry === undefined && planHydrated) return;
    const split = splitFastHours(savedPlan.customHours);
    setPlan(savedPlan.plan);
    setCustomHoursInput(String(split.hours));
    setCustomMinutesInput(String(split.minutes));
    if (!planHydrated) setPlanHydrated(true);
  }, [savedPlan.plan, savedPlan.customHours, planEntry, planHydrated]);

  // Never store a countdown value — only the current device timestamp
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [timeModal, setTimeModal] = useState<TimeModalState | null>(null);

  useBackClose(timeModal !== null, () => setTimeModal(null));

  // Tick every second only while a fast is active
  useEffect(() => {
    if (!activeFast) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeFast?.id, activeFast?.startedAt, activeFast?.fastHours]);

  // Recompute immediately when app returns to foreground
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      setNowTick(Date.now());
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  const parseIntStrict = (raw: string): number => {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return NaN;
    return Number(trimmed);
  };

  const parsedCustomHours = useMemo(() => parseIntStrict(customHoursInput), [customHoursInput]);
  const parsedCustomMinutes = useMemo(() => {
    if (customMinutesInput.trim() === '') return 0;
    return parseIntStrict(customMinutesInput);
  }, [customMinutesInput]);

  const customValidationError = useMemo(
    () => validateCustomHoursMinutes(parsedCustomHours, parsedCustomMinutes),
    [parsedCustomHours, parsedCustomMinutes]
  );

  const parsedCustomDecimal = useMemo(() => {
    if (customValidationError !== null) return NaN;
    return toFastHoursDecimal(parsedCustomHours, parsedCustomMinutes);
  }, [customValidationError, parsedCustomHours, parsedCustomMinutes]);

  const persistPlan = async (nextPlan: FastPlan, nextCustom: number) => {
    try {
      await saveFastingPlan({ plan: nextPlan, customHours: clampCustomHours(nextCustom) });
    } catch {
      // ignore setting write error
    }
  };

  const handleSelectPlan = async (nextPlan: FastPlan) => {
    setErrorMsg(null);
    setPlan(nextPlan);
    const customNum = Number.isFinite(parsedCustomDecimal)
      ? clampCustomHours(parsedCustomDecimal)
      : savedPlan.customHours;
    const split = splitFastHours(customNum);
    setCustomHoursInput(String(split.hours));
    setCustomMinutesInput(String(split.minutes));
    await persistPlan(nextPlan, customNum);
  };

  const handleCustomTimeChange = (rawHours: string, rawMinutes: string) => {
    setCustomHoursInput(rawHours);
    setCustomMinutesInput(rawMinutes);
    setErrorMsg(null);
    const h = parseIntStrict(rawHours);
    const m = rawMinutes.trim() === '' ? 0 : parseIntStrict(rawMinutes);
    if (validateCustomHoursMinutes(h, m) === null) {
      void persistPlan('custom', toFastHoursDecimal(h, m));
    }
  };

  const handleStart = async () => {
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);
    if (activeFast) {
      setErrorMsg('Masih ada puasa yang sedang berjalan. Akhiri dulu sebelum memulai yang baru.');
      return;
    }
    if (plan === 'custom' && customValidationError !== null) {
      setErrorMsg(customValidationError);
      return;
    }
    setBusy(true);
    try {
      const hours = plan === 'custom' ? parsedCustomDecimal : resolveFastHours(plan);
      await startFast(plan, hours, Date.now());
      await persistPlan(plan, plan === 'custom' ? hours : savedPlan.customHours);
      setNowTick(Date.now());
      setStatusMsg(`Puasa ${formatPlanLabel(plan, hours)} dimulai.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulai puasa.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnd = async () => {
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!activeFast) {
      setErrorMsg('Belum ada puasa yang sedang berjalan.');
      return;
    }
    setBusy(true);
    try {
      const now = Date.now();
      await endFast(activeFast.id, now);
      setStatusMsg('Puasa selesai disimpan ke Riwayat.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengakhiri puasa.');
    } finally {
      setBusy(false);
    }
  };

  const openTimeModal = (mode: 'start' | 'end') => {
    if (!activeFast) return;
    const now = Date.now();
    setErrorMsg(null);
    setTimeModal({
      mode,
      startDate: toLocalDateInput(activeFast.startedAt),
      startTime: toLocalTimeInput(activeFast.startedAt),
      endDate: toLocalDateInput(now),
      endTime: toLocalTimeInput(now),
      error: null,
    });
  };

  const handleSaveTimeModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFast || !timeModal || busy) return;

    const startMs = combineLocalDateAndTime(timeModal.startDate, timeModal.startTime);
    if (startMs === null) {
      setTimeModal((prev) => (prev ? { ...prev, error: 'Tanggal atau jam mulai tidak valid.' } : null));
      return;
    }

    if (timeModal.mode === 'start') {
      const err = validateFastRange(startMs, null, { maxNow: Date.now() });
      if (err) {
        setTimeModal((prev) => (prev ? { ...prev, error: err } : null));
        return;
      }
      setBusy(true);
      try {
        await updateFast(activeFast.id, { startedAt: startMs, endedAt: null });
        setNowTick(Date.now());
        setTimeModal(null);
        setStatusMsg('Waktu mulai puasa diperbarui.');
      } catch (err2) {
        setTimeModal((prev) =>
          prev
            ? { ...prev, error: err2 instanceof Error ? err2.message : 'Gagal menyimpan waktu mulai.' }
            : null
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    const endMs = combineLocalDateAndTime(timeModal.endDate, timeModal.endTime);
    if (endMs === null) {
      setTimeModal((prev) => (prev ? { ...prev, error: 'Tanggal atau jam akhir tidak valid.' } : null));
      return;
    }
    const err = validateFastRange(startMs, endMs);
    if (err) {
      setTimeModal((prev) => (prev ? { ...prev, error: err } : null));
      return;
    }
    setBusy(true);
    try {
      await updateFast(activeFast.id, { startedAt: startMs, endedAt: endMs });
      setTimeModal(null);
      setStatusMsg('Puasa diakhiri dan disimpan ke Riwayat.');
    } catch (err2) {
      setTimeModal((prev) =>
        prev
          ? { ...prev, error: err2 instanceof Error ? err2.message : 'Gagal menyimpan waktu akhir.' }
          : null
      );
    } finally {
      setBusy(false);
    }
  };

  const activeStatus = useMemo(
    () => (activeFast ? computeFastStatus(activeFast, nowTick) : null),
    [activeFast, nowTick]
  );

  const selectedHours =
    plan === 'custom'
      ? Number.isFinite(parsedCustomDecimal)
        ? clampCustomHours(parsedCustomDecimal)
        : savedPlan.customHours
      : resolveFastHours(plan);

  const estimatedEatWindow = useMemo(() => {
    const startRef = activeFast ? activeFast.startedAt : nowTick;
    const hoursRef = activeFast ? activeFast.fastHours : selectedHours;
    return formatEatingWindow(startRef + fastHoursToMs(hoursRef), nowTick);
  }, [activeFast, nowTick, selectedHours]);

  return (
    <section
      className="md:col-span-12 pk-fast-card p-4 flex flex-col gap-3"
      aria-label="Timer puasa intermiten"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl pk-badge-emerald flex items-center justify-center shrink-0">
            <Timer className="w-4 h-4" />
          </div>
          <h2 className="text-base font-extrabold tracking-tight pk-text">
            Puasa Intermiten
          </h2>
        </div>
        <span className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold pk-badge-emerald tabular-nums whitespace-nowrap">
          {activeFast
            ? `Target: ${formatPlanLabel(activeFast.plan, activeFast.fastHours)}`
            : `Target: ${formatPlanLabel(plan, selectedHours)}`}
        </span>
      </div>

      {/* Pilihan pola */}
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-4 gap-2">
          {FAST_PLAN_OPTIONS.map((opt) => {
            const active = plan === opt.plan;
            const displayLabel = opt.plan === 'custom' ? 'Atur Sendiri' : opt.label;
            return (
              <button
                key={opt.plan}
                type="button"
                onClick={() => void handleSelectPlan(opt.plan)}
                className={`min-h-[44px] px-1.5 text-xs font-bold leading-tight transition-all rounded-xl ${
                  active
                    ? 'pk-btn-primary shadow-[0_0_20px_rgba(16,185,129,0.25)]'
                    : 'pk-btn-ghost'
                }`}
              >
                {displayLabel}
              </button>
            );
          })}
        </div>

        {plan === 'custom' && (
          <div className="flex flex-wrap items-end gap-2.5 pt-0.5">
            <div>
              <label
                htmlFor="fast-custom-hours"
                className="block text-xs font-semibold pk-text-secondary mb-1 whitespace-nowrap"
              >
                Jam (0–23)
              </label>
              <input
                id="fast-custom-hours"
                type="number"
                min={0}
                max={FAST_MAX_HOURS}
                step={1}
                inputMode="numeric"
                value={customHoursInput}
                onChange={(e) => handleCustomTimeChange(e.target.value, customMinutesInput)}
                className="w-20 min-h-[44px] pk-input px-3 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label
                htmlFor="fast-custom-minutes"
                className="block text-xs font-semibold pk-text-secondary mb-1 whitespace-nowrap"
              >
                Menit (0–59)
              </label>
              <input
                id="fast-custom-minutes"
                type="number"
                min={0}
                max={59}
                step={1}
                inputMode="numeric"
                value={customMinutesInput}
                onChange={(e) => handleCustomTimeChange(customHoursInput, e.target.value)}
                className="w-20 min-h-[44px] pk-input px-3 text-sm font-bold tabular-nums"
              />
            </div>
            <span className="text-xs pk-text-muted tabular-nums pb-3">
              {customValidationError === null
                ? `Total ${formatHoursMinutesCompact(parsedCustomDecimal)} · Makan ${formatDurationHm((24 * 60 - (parsedCustomHours * 60 + parsedCustomMinutes)) * 60_000)}`
                : customValidationError}
            </span>
          </div>
        )}
      </div>

      {/* Status timer */}
      {activeFast && activeStatus ? (
        <div className="flex flex-col gap-3">
          {activeStatus.reachedTarget && (
            <div
              className="flex items-center gap-2 rounded-xl pk-badge-emerald px-3 py-2 text-xs font-bold"
              role="status"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Target tercapai — timer tetap berjalan hingga kamu akhiri.</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl pk-surface-alt p-3">
              <div className="text-xs font-medium pk-text-muted">
                Sudah berjalan
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight pk-text mt-0.5">
                {formatDurationHms(activeStatus.elapsedMs)}
              </div>
              <div className="text-xs pk-text-muted mt-1 tabular-nums">
                Mulai {formatEatingWindow(activeFast.startedAt, nowTick)}
              </div>
            </div>

            <div className="rounded-xl pk-surface-alt p-3">
              <div className="text-xs font-medium pk-text-muted">
                {activeStatus.reachedTarget ? 'Status target' : 'Sisa menuju target'}
              </div>
              <div
                className={`text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight mt-0.5 ${
                  activeStatus.reachedTarget ? 'pk-accent-text' : 'pk-text'
                }`}
              >
                {activeStatus.reachedTarget
                  ? 'Target tercapai'
                  : formatDurationHms(activeStatus.remainingMs)}
              </div>
              <div className="text-xs pk-text-muted mt-1 tabular-nums">
                {activeStatus.reachedTarget
                  ? `Target ${formatHoursMinutesCompact(activeFast.fastHours)} (${Math.round(activeStatus.progress * 100)}%)`
                  : `Sisa ${formatDurationHm(activeStatus.remainingMs)} · Target ${formatHoursMinutesCompact(activeFast.fastHours)} (${Math.round(activeStatus.progress * 100)}%)`}
              </div>
            </div>

            <div className="rounded-xl pk-surface-alt p-3">
              <div className="text-xs font-medium pk-text-muted">
                Jendela makan dibuka
              </div>
              <div className="text-lg sm:text-xl font-extrabold tabular-nums pk-accent-text mt-1">
                {estimatedEatWindow}
              </div>
              <button
                type="button"
                onClick={() => openTimeModal('start')}
                className="mt-1 min-h-[36px] inline-flex items-center gap-1.5 text-xs font-semibold pk-text-secondary hover:opacity-80 underline underline-offset-2"
              >
                <Pencil className="w-3.5 h-3.5" />
                Ubah waktu mulai
              </button>
            </div>
          </div>

          <div
            className="w-full h-2 rounded-full pk-track overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(activeStatus.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] transition-[width] duration-300"
              style={{ width: `${Math.min(100, activeStatus.progress * 100)}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-xs pk-text-muted tabular-nums min-w-0">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            Belum ada puasa aktif · Jendela makan: {estimatedEatWindow}
          </span>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs font-bold pk-danger-text" role="alert">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p className="text-xs font-bold pk-accent-text" role="status">
          {statusMsg}
        </p>
      )}

      {/* Tombol aksi 50/50 */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleStart()}
          className={`min-h-[48px] px-4 text-sm font-bold flex items-center justify-center gap-2 transition-all rounded-xl ${
            activeFast
              ? 'pk-btn-ghost opacity-80'
              : 'pk-btn-primary shadow-[0_0_20px_rgba(16,185,129,0.25)]'
          } disabled:opacity-50`}
        >
          <Play className="w-4 h-4 shrink-0" />
          Mulai Puasa
        </button>

        <button
          type="button"
          disabled={busy || !activeFast}
          onClick={() => void handleEnd()}
          className={`min-h-[48px] px-4 text-sm font-bold flex items-center justify-center gap-2 transition-all rounded-xl pk-btn-ghost ${
            activeFast ? '' : 'opacity-50'
          } disabled:cursor-not-allowed`}
        >
          <Square className="w-4 h-4 shrink-0" />
          Akhiri Puasa
        </button>
      </div>

      {activeFast && (
        <button
          type="button"
          disabled={busy}
          onClick={() => openTimeModal('end')}
          className="w-full min-h-[44px] px-4 pk-btn-ghost rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Pencil className="w-3.5 h-3.5 shrink-0" />
          Akhiri di jam manual
        </button>
      )}

      {/* Modal ubah waktu mulai / akhir manual */}
      {timeModal && activeFast && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={timeModal.mode === 'start' ? 'Ubah waktu mulai puasa' : 'Akhiri puasa manual'}
          onClick={() => setTimeModal(null)}
        >
          <form
            onSubmit={handleSaveTimeModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md pk-modal rounded-t-3xl sm:rounded-2xl p-5 flex flex-col gap-3 pb-safe"
          >
            <div className="flex items-center justify-between gap-2 border-b pk-divider pb-3">
              <h3 className="text-lg font-extrabold pk-text">
                {timeModal.mode === 'start' ? 'Ubah waktu mulai' : 'Akhiri di jam manual'}
              </h3>
              <button
                type="button"
                onClick={() => setTimeModal(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl pk-btn-ghost"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTimeModal((prev) => (prev ? { ...prev, mode: 'start', error: null } : null))}
                className={`min-h-[44px] text-xs font-bold rounded-xl ${
                  timeModal.mode === 'start'
                    ? 'pk-btn-primary shadow-[0_0_20px_rgba(16,185,129,0.2)]'
                    : 'pk-btn-ghost'
                }`}
              >
                Ubah mulai saja
              </button>
              <button
                type="button"
                onClick={() => setTimeModal((prev) => (prev ? { ...prev, mode: 'end', error: null } : null))}
                className={`min-h-[44px] text-xs font-bold rounded-xl ${
                  timeModal.mode === 'end'
                    ? 'pk-btn-primary shadow-[0_0_20px_rgba(16,185,129,0.2)]'
                    : 'pk-btn-ghost'
                }`}
              >
                Set waktu akhir
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="fm-start-date"
                  className="block text-xs font-semibold pk-text-secondary mb-1"
                >
                  Tanggal mulai
                </label>
                <input
                  id="fm-start-date"
                  type="date"
                  value={timeModal.startDate}
                  onChange={(e) =>
                    setTimeModal((prev) => (prev ? { ...prev, startDate: e.target.value, error: null } : null))
                  }
                  className="w-full min-h-[44px] pk-input px-2.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="fm-start-time"
                  className="block text-xs font-semibold pk-text-secondary mb-1"
                >
                  Jam mulai
                </label>
                <input
                  id="fm-start-time"
                  type="time"
                  value={timeModal.startTime}
                  onChange={(e) =>
                    setTimeModal((prev) => (prev ? { ...prev, startTime: e.target.value, error: null } : null))
                  }
                  className="w-full min-h-[44px] pk-input px-2.5 text-sm tabular-nums"
                />
              </div>
            </div>

            {timeModal.mode === 'end' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="fm-end-date"
                    className="block text-xs font-semibold pk-text-secondary mb-1"
                  >
                    Tanggal akhir
                  </label>
                  <input
                    id="fm-end-date"
                    type="date"
                    value={timeModal.endDate}
                    onChange={(e) =>
                      setTimeModal((prev) => (prev ? { ...prev, endDate: e.target.value, error: null } : null))
                    }
                    className="w-full min-h-[44px] pk-input px-2.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="fm-end-time"
                    className="block text-xs font-semibold pk-text-secondary mb-1"
                  >
                    Jam akhir
                  </label>
                  <input
                    id="fm-end-time"
                    type="time"
                    value={timeModal.endTime}
                    onChange={(e) =>
                      setTimeModal((prev) => (prev ? { ...prev, endTime: e.target.value, error: null } : null))
                    }
                    className="w-full min-h-[44px] pk-input px-2.5 text-sm tabular-nums"
                  />
                </div>
              </div>
            )}

            <p className="text-xs pk-text-muted tabular-nums">
              Saat ini: mulai {formatLocalTime(activeFast.startedAt)} · durasi maksimal 48 jam.
            </p>

            {timeModal.error && (
              <p className="text-xs font-bold pk-danger-text" role="alert">
                {timeModal.error}
              </p>
            )}

            <div className="flex gap-2 justify-end pt-1">
              <button
                type="button"
                onClick={() => setTimeModal(null)}
                className="min-h-[44px] px-4 pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-5 pk-btn-primary text-sm font-bold shadow-[0_0_20px_rgba(16,185,129,0.2)] disabled:opacity-50"
              >
                {timeModal.mode === 'start' ? 'Simpan waktu' : 'Simpan & akhiri'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
