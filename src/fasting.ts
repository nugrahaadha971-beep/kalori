import type { FastEntry, FastPlan, FastingPlanSetting } from './types';
import { localDate } from './lib';

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const FAST_MAX_DURATION_MS = 48 * HOUR_MS;
export const FAST_MIN_HOURS = 1;
export const FAST_MAX_HOURS = 23;
export const FAST_MIN_MINUTES_TOTAL = 60;
export const FAST_MAX_MINUTES_TOTAL = 23 * 60 + 59;
export const FAST_MAX_HOURS_DECIMAL = FAST_MAX_MINUTES_TOTAL / 60;

export const DEFAULT_FAST_PLAN: FastingPlanSetting = {
  plan: '16:8',
  customHours: 16,
};

export const FAST_PLAN_OPTIONS: { plan: FastPlan; label: string; hours: number | null }[] = [
  { plan: '16:8', label: '16:8', hours: 16 },
  { plan: '18:6', label: '18:6', hours: 18 },
  { plan: '20:4', label: '20:4', hours: 20 },
  { plan: 'custom', label: 'Atur sendiri', hours: null },
];

export function toFastHoursDecimal(hours: number, minutes: number): number {
  const totalMin = Math.floor(hours) * 60 + Math.floor(minutes);
  return Math.round((totalMin / 60) * 10000) / 10000;
}

export function splitFastHours(fastHours: number): { hours: number; minutes: number } {
  if (!Number.isFinite(fastHours) || fastHours <= 0) return { hours: 16, minutes: 0 };
  const totalMin = Math.min(
    FAST_MAX_MINUTES_TOTAL,
    Math.max(FAST_MIN_MINUTES_TOTAL, Math.round(fastHours * 60))
  );
  return { hours: Math.floor(totalMin / 60), minutes: totalMin % 60 };
}

export function validateCustomHoursMinutes(hours: number, minutes: number): string | null {
  if (!Number.isFinite(hours) || !Number.isInteger(hours) || hours < 0 || hours > FAST_MAX_HOURS) {
    return `Jam harus bilangan bulat 0 sampai ${FAST_MAX_HOURS}.`;
  }
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
    return 'Menit harus bilangan bulat 0 sampai 59.';
  }
  const totalMin = hours * 60 + minutes;
  if (totalMin < FAST_MIN_MINUTES_TOTAL) {
    return 'Total durasi puasa minimal 1 jam.';
  }
  if (totalMin > FAST_MAX_MINUTES_TOTAL) {
    return 'Total durasi puasa maksimal 23 jam 59 menit.';
  }
  return null;
}

export function clampCustomHours(hours: number): number {
  if (!Number.isFinite(hours)) return 16;
  const totalMin = Math.min(
    FAST_MAX_MINUTES_TOTAL,
    Math.max(FAST_MIN_MINUTES_TOTAL, Math.round(hours * 60))
  );
  return Math.round((totalMin / 60) * 10000) / 10000;
}

export function formatHoursMinutesCompact(fastHours: number): string {
  const totalMin = Math.max(0, Math.round(fastHours * 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}j`;
  return `${h}j ${m}m`;
}

export function fastHoursToMs(fastHours: number): number {
  return Math.round(Math.max(FAST_MIN_HOURS, fastHours) * 60) * 60_000;
}

export function resolveFastHours(plan: FastPlan, customHours = 16): number {
  if (plan === '16:8') return 16;
  if (plan === '18:6') return 18;
  if (plan === '20:4') return 20;
  return clampCustomHours(customHours);
}

export function formatPlanLabel(plan: FastPlan, fastHours: number): string {
  if (plan === 'custom') return `Atur sendiri (${formatHoursMinutesCompact(fastHours)})`;
  return plan;
}

export function normalizePlanSetting(raw: unknown): FastingPlanSetting {
  if (!raw || typeof raw !== 'object') return DEFAULT_FAST_PLAN;
  const rec = raw as Record<string, unknown>;
  const planRaw = rec.plan;
  const plan: FastPlan =
    planRaw === '16:8' || planRaw === '18:6' || planRaw === '20:4' || planRaw === 'custom'
      ? planRaw
      : '16:8';
  const customHours =
    typeof rec.customHours === 'number' &&
    Number.isFinite(rec.customHours) &&
    rec.customHours >= FAST_MIN_HOURS &&
    rec.customHours < 24
      ? clampCustomHours(rec.customHours)
      : 16;
  return { plan, customHours };
}

export function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

export function formatDurationHms(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function formatDurationHm(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}j`;
  return `${h}j ${m}m`;
}

export interface FastStatus {
  elapsedMs: number;
  targetMs: number;
  targetEndAt: number;
  remainingMs: number;
  progress: number;
  reachedTarget: boolean;
  isActive: boolean;
}

export function computeFastStatus(
  fast: Pick<FastEntry, 'startedAt' | 'endedAt' | 'fastHours'>,
  now: number
): FastStatus {
  const isActive = fast.endedAt === null;
  const endRef = isActive ? now : fast.endedAt!;
  const elapsedMs = Math.max(0, endRef - fast.startedAt);
  const targetMs = fastHoursToMs(fast.fastHours);
  const targetEndAt = fast.startedAt + targetMs;
  const remainingMs = Math.max(0, targetEndAt - endRef);
  const reachedTarget = elapsedMs >= targetMs;
  const progress = Math.min(1, Math.max(0, elapsedMs / targetMs));
  return {
    elapsedMs,
    targetMs,
    targetEndAt,
    remainingMs,
    progress,
    reachedTarget,
    isActive,
  };
}

export function validateFastRange(
  startedAt: number,
  endedAt: number | null,
  options?: { maxNow?: number }
): string | null {
  if (!Number.isFinite(startedAt) || startedAt <= 0) {
    return 'Waktu mulai tidak valid.';
  }
  if (options?.maxNow !== undefined && startedAt > options.maxNow) {
    return 'Waktu mulai tidak boleh melebihi waktu saat ini.';
  }
  if (endedAt !== null) {
    if (!Number.isFinite(endedAt) || endedAt <= 0) {
      return 'Waktu akhir tidak valid.';
    }
    if (endedAt < startedAt) {
      return 'Waktu akhir tidak boleh sebelum waktu mulai.';
    }
    if (endedAt - startedAt > FAST_MAX_DURATION_MS) {
      return 'Durasi puasa maksimal 48 jam.';
    }
  }
  return null;
}

export function toLocalDateInput(ms: number): string {
  return localDate(new Date(ms));
}

export function toLocalTimeInput(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function combineLocalDateAndTime(dateStr: string, timeStr: string): number | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const tm = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!dm || !tm) return null;
  const y = Number(dm[1]);
  const mo = Number(dm[2]);
  const day = Number(dm[3]);
  const h = Number(tm[1]);
  const min = Number(tm[2]);
  if (mo < 1 || mo > 12 || day < 1 || day > 31 || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  const d = new Date(y, mo - 1, day, h, min, 0, 0);
  if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== day) {
    return null;
  }
  return d.getTime();
}

export function formatLocalTime(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatEatingWindow(targetEndAt: number, now: number): string {
  const targetDateStr = localDate(new Date(targetEndAt));
  const todayStr = localDate(new Date(now));
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = localDate(tomorrow);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = localDate(yesterday);
  const clock = formatLocalTime(targetEndAt);
  if (targetDateStr === todayStr) return `Hari ini, ${clock}`;
  if (targetDateStr === tomorrowStr) return `Besok, ${clock}`;
  if (targetDateStr === yesterdayStr) return `Kemarin, ${clock}`;
  const fmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(
    new Date(targetEndAt)
  );
  return `${fmt}, ${clock}`;
}

export function formatFastDateLabel(ms: number): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(ms));
}

export function summarizeFasts30Days(
  fasts: FastEntry[],
  now = Date.now()
): {
  recent: FastEntry[];
  completedCount: number;
  targetReachedCount: number;
  avgDurationMs: number | null;
} {
  const cutoffDate = new Date(now);
  cutoffDate.setHours(0, 0, 0, 0);
  cutoffDate.setDate(cutoffDate.getDate() - 29);
  const cutoffMs = cutoffDate.getTime();

  const recent = fasts
    .filter((f) => f.startedAt >= cutoffMs)
    .sort((a, b) => b.startedAt - a.startedAt);

  const completed = recent.filter((f) => f.endedAt !== null);
  const completedCount = completed.length;
  const targetReachedCount = completed.filter(
    (f) => f.endedAt! - f.startedAt >= fastHoursToMs(f.fastHours)
  ).length;
  const avgDurationMs =
    completedCount > 0
      ? completed.reduce((sum, f) => sum + Math.max(0, f.endedAt! - f.startedAt), 0) /
        completedCount
      : null;

  return { recent, completedCount, targetReachedCount, avgDurationMs };
}

export function selectFastsForMerge(
  existing: FastEntry[],
  incoming: FastEntry[]
): FastEntry[] {
  const existingById = new Map(existing.map((f) => [f.id, f]));
  let activeId: string | null = existing.find((f) => f.endedAt === null)?.id ?? null;
  const toPut: FastEntry[] = [];

  for (const raw of incoming) {
    const prev = existingById.get(raw.id);
    if (prev && raw.updatedAt <= prev.updatedAt) continue;

    // Prevent ending up with two active fasts during merge
    if (raw.endedAt === null && activeId !== null && activeId !== raw.id) {
      continue;
    }

    if (prev && prev.id === activeId && raw.endedAt !== null) {
      activeId = null;
    } else if (raw.endedAt === null) {
      activeId = raw.id;
    }

    existingById.set(raw.id, raw);
    toPut.push(raw);
  }

  return toPut;
}
