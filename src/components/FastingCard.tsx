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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [timeModal, setTimeModal] = useState<TimeModalState | null>(null);

  useBackClose(settingsOpen, () => setSettingsOpen(false));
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

  const displayPlan = activeFast ? activeFast.plan : plan;
  const displayTargetHours = activeFast ? activeFast.fastHours : selectedHours;
  const pillPlanLabel =
    displayPlan === 'custom'
      ? formatHoursMinutesCompact(displayTargetHours)
      : displayPlan;

  return (
    <section
      className="md:col-span-12 pk-fast-card p-3.5 flex flex-col gap-2.5"
      aria-label="Timer puasa intermiten"
    >
      {/* Baris atas: ikon, judul, pill Atur */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl pk-badge-emerald flex items-center justify-center shrink-0">
            <Timer className="w-4 h-4" />
          </div>
          <h2 className="text-base font-extrabold tracking-tight pk-text truncate">
            Puasa
          </h2>
        </div>

        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setSettingsOpen(true);
          }}
          aria-expanded={settingsOpen}
          aria-label={`Atur pola puasa, saat ini ${formatPlanLabel(displayPlan, displayTargetHours)}`}
          className="min-h-[44px] -my-1.5 inline-flex items-center gap-1.5 rounded-full px-3 text-xs font-bold pk-badge-emerald tabular-nums whitespace-nowrap shrink-0 hover:brightness-105 transition-all"
        >
          <span>Atur · {pillPlanLabel}</span>
          <Pencil className="w-3 h-3 shrink-0" />
        </button>
      </div>

      {/* Baris tengah: waktu berjalan / target + sisa waktu di kanan */}
      <div className="flex items-baseline justify-between gap-2 tabular-nums min-w-0">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-2xl font-extrabold tracking-tight pk-text truncate">
            {activeFast && activeStatus ? formatDurationHms(activeStatus.elapsedMs) : '00:00:00'}
          </span>
          <span className="text-sm font-bold pk-text-muted whitespace-nowrap shrink-0">
            / {formatHoursMinutesCompact(displayTargetHours)}
          </span>
        </div>
        <span
          className={`text-xs shrink-0 whitespace-nowrap ${
            activeStatus?.reachedTarget ? 'font-bold pk-accent-text' : 'pk-text-muted'
          }`}
        >
          {activeFast && activeStatus
            ? activeStatus.reachedTarget
              ? 'Target tercapai'
              : `Sisa ${formatDurationHm(activeStatus.remainingMs)}`
            : 'Belum mulai'}
        </span>
      </div>

      {/* Progress bar */}
      <div
        className="w-full h-2.5 rounded-full pk-track overflow-hidden"
        role="progressbar"
        aria-valuenow={activeStatus ? Math.round(activeStatus.progress * 100) : 0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progres puasa"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] transition-[width] duration-300"
          style={{ width: `${activeStatus ? Math.min(100, activeStatus.progress * 100) : 0}%` }}
        />
      </div>

      {/* Info ringkas 1 baris */}
      <div className="flex items-center gap-1.5 text-xs pk-text-muted tabular-nums min-w-0">
        {activeStatus?.reachedTarget ? (
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 pk-accent-text" />
        ) : (
          <Clock className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="truncate">
          {activeFast && activeStatus
            ? activeStatus.reachedTarget
              ? `Mulai ${formatEatingWindow(activeFast.startedAt, nowTick)} · Target tercapai`
              : `Mulai ${formatEatingWindow(activeFast.startedAt, nowTick)} · Buka ${estimatedEatWindow}`
            : `Jendela makan: ${estimatedEatWindow}`}
        </span>
      </div>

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

      {/* Bawah: satu tombol penuh sesuai status */}
      {activeFast ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleEnd()}
          className="w-full min-h-[44px] px-4 text-sm font-bold flex items-center justify-center gap-2 transition-all rounded-xl pk-btn-ghost disabled:opacity-50"
        >
          <Square className="w-4 h-4 shrink-0" />
          Akhiri Puasa
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleStart()}
          className="w-full min-h-[44px] px-4 text-sm font-bold flex items-center justify-center gap-2 transition-all rounded-xl pk-btn-primary shadow-[0_0_20px_rgba(16,185,129,0.25)] disabled:opacity-50"
        >
          <Play className="w-4 h-4 shrink-0" />
          Mulai Puasa
        </button>
      )}

      {/* Panel bawah: Atur pola, jam/menit, dan ubah waktu mulai/akhir */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Atur puasa intermiten"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md pk-modal rounded-t-3xl sm:rounded-2xl p-4 sm:p-5 max-h-[85dvh] overflow-y-auto flex flex-col gap-3 pb-safe"
          >
            <div className="flex items-center justify-between gap-2 border-b pk-divider pb-3">
              <h3 className="text-lg font-extrabold tracking-tight pk-text">
                Atur Puasa
              </h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl pk-btn-ghost"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold pk-text-secondary">
                Pilih pola puasa
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {FAST_PLAN_OPTIONS.map((opt) => {
                  const active = plan === opt.plan;
                  const displayLabel = opt.plan === 'custom' ? 'Atur sendiri' : opt.label;
                  return (
                    <button
                      key={opt.plan}
                      type="button"
                      onClick={() => void handleSelectPlan(opt.plan)}
                      className={`min-h-[44px] px-2 text-xs font-bold leading-tight transition-all rounded-xl ${
                        active
                          ? 'pk-btn-primary shadow-[0_0_20px_rgba(16,185,129,0.2)]'
                          : 'pk-btn-ghost'
                      }`}
                    >
                      {displayLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl pk-surface-alt p-3 flex flex-col gap-2">
              <span className="text-xs font-semibold pk-text-secondary">
                Durasi kustom (jam & menit)
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="fast-custom-hours"
                    className="block text-xs font-medium pk-text-muted mb-1"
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
                    onChange={(e) => {
                      if (plan !== 'custom') setPlan('custom');
                      handleCustomTimeChange(e.target.value, customMinutesInput);
                    }}
                    className="w-full min-h-[44px] pk-input px-3 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="fast-custom-minutes"
                    className="block text-xs font-medium pk-text-muted mb-1"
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
                    onChange={(e) => {
                      if (plan !== 'custom') setPlan('custom');
                      handleCustomTimeChange(customHoursInput, e.target.value);
                    }}
                    className="w-full min-h-[44px] pk-input px-3 text-sm font-bold tabular-nums"
                  />
                </div>
              </div>
              <p
                className={`text-xs tabular-nums ${
                  customValidationError === null ? 'pk-text-muted' : 'font-bold pk-danger-text'
                }`}
              >
                {customValidationError === null
                  ? `Total ${formatHoursMinutesCompact(parsedCustomDecimal)} · Makan ${formatDurationHm((24 * 60 - (parsedCustomHours * 60 + parsedCustomMinutes)) * 60_000)}`
                  : customValidationError}
              </p>
            </div>

            {activeFast ? (
              <div className="border-t pk-divider pt-3 flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold pk-text-secondary">
                    Waktu puasa aktif
                  </span>
                  <span className="text-xs pk-text-muted tabular-nums">
                    Mulai {formatLocalTime(activeFast.startedAt)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setSettingsOpen(false);
                      openTimeModal('start');
                    }}
                    className="min-h-[44px] px-3 pk-btn-ghost rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5 shrink-0" />
                    Ubah mulai
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setSettingsOpen(false);
                      openTimeModal('end');
                    }}
                    className="min-h-[44px] px-3 pk-btn-ghost rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5 shrink-0" />
                    Ubah akhir
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs pk-text-muted">
                Ubah waktu mulai atau akhir tersedia saat puasa sedang berjalan.
              </p>
            )}

            <div className="pt-1 border-t pk-divider flex justify-end">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="w-full sm:w-auto min-h-[44px] px-5 pk-btn-primary text-sm font-bold"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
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
