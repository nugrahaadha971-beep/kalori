import { z } from 'zod';
import { db } from './db';
import {
  WATER_DEFAULT_TARGET_ML,
  WATER_MAX_ML,
  WATER_MAX_TARGET_ML,
  WATER_MIN_ML,
  WATER_MIN_TARGET_ML,
  dateSchema,
  hashPayload,
  localDate,
  normalizeWaterTarget,
} from './lib';
import type {
  Payload,
  Item,
  Meal,
  FoodLog,
  Macro,
  FavoriteFood,
  FavoriteItem,
  WeightEntry,
  WaterEntry,
  FastEntry,
  FastPlan,
  FastingPlanSetting,
} from './types';
import {
  FAST_MAX_HOURS_DECIMAL,
  FAST_MIN_HOURS,
  clampCustomHours,
  resolveFastHours,
  selectFastsForMerge,
  validateFastRange,
} from './fasting';

export const LAST_BACKUP_KEY = 'lastBackupAt';
const BACKUP_SNOOZE_KEY = 'pk-backup-remind-after';
const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_REMINDER_DAYS = 14;

export function getLastBackupAt(): number | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_KEY);
    if (!raw) return null;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

export function recordBackupNow(now = Date.now()): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, String(now));
    localStorage.removeItem(BACKUP_SNOOZE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function snoozeBackupReminder(now = Date.now()): void {
  try {
    localStorage.setItem(BACKUP_SNOOZE_KEY, String(now + DAY_MS));
  } catch {
    // ignore storage errors
  }
}

export function shouldShowBackupReminder(
  oldestCreatedAt: number | null,
  now = Date.now()
): { show: boolean; daysSince: number | null; neverBackedUp: boolean } {
  try {
    const snoozeRaw = localStorage.getItem(BACKUP_SNOOZE_KEY);
    const snoozeUntil = snoozeRaw ? Number(snoozeRaw) : 0;
    if (Number.isFinite(snoozeUntil) && now < snoozeUntil) {
      return { show: false, daysSince: null, neverBackedUp: false };
    }
  } catch {
    // ignore
  }

  const last = getLastBackupAt();
  if (last !== null) {
    const days = Math.floor((now - last) / DAY_MS);
    return {
      show: now - last >= BACKUP_REMINDER_DAYS * DAY_MS,
      daysSince: days,
      neverBackedUp: false,
    };
  }

  if (oldestCreatedAt !== null && Number.isFinite(oldestCreatedAt)) {
    const days = Math.floor((now - oldestCreatedAt) / DAY_MS);
    return {
      show: now - oldestCreatedAt >= BACKUP_REMINDER_DAYS * DAY_MS,
      daysSince: days,
      neverBackedUp: true,
    };
  }

  return { show: false, daysSince: null, neverBackedUp: true };
}

function normalizeGroupName(group?: string): string | undefined {
  const clean = group?.trim();
  return clean ? clean : undefined;
}

export function normalizeGroupKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

const groupKey = normalizeGroupKey;

export function resolveGroupForLog(
  sameDateMealLogs: FoodLog[],
  rawGroup: string | undefined,
  currentLog?: FoodLog,
  makeId: () => string = () => crypto.randomUUID()
): { group?: string; groupId?: string } {
  const cleanGroup = normalizeGroupName(rawGroup);
  if (!cleanGroup) {
    return { group: undefined, groupId: undefined };
  }
  const targetKey = groupKey(cleanGroup);
  if (
    currentLog?.group &&
    currentLog.groupId &&
    groupKey(currentLog.group) === targetKey
  ) {
    return { group: cleanGroup, groupId: currentLog.groupId };
  }
  const match = sameDateMealLogs.find(
    (l) =>
      l.id !== currentLog?.id &&
      l.group &&
      l.groupId &&
      groupKey(l.group) === targetKey
  );
  return {
    group: cleanGroup,
    groupId: match?.groupId ?? makeId(),
  };
}

export function selectFavoritesForMerge(
  existing: FavoriteFood[],
  incoming: FavoriteFood[]
): FavoriteFood[] {
  const existingIds = new Set(existing.map((f) => f.id));
  const existingNames = new Set(existing.map((f) => groupKey(f.name)));
  const toAdd: FavoriteFood[] = [];
  for (const fav of incoming) {
    const key = groupKey(fav.name);
    if (existingIds.has(fav.id) || existingNames.has(key)) continue;
    existingIds.add(fav.id);
    existingNames.add(key);
    toAdd.push(fav);
  }
  return toAdd;
}

export function selectTargetsForMerge(
  existing: { effectiveFrom: string }[],
  incoming: { effectiveFrom: string; kcal: number; proteinG: number; carbsG: number; fatG: number }[]
) {
  const existingDates = new Set(existing.map((t) => t.effectiveFrom));
  const toAdd: typeof incoming = [];
  for (const t of incoming) {
    if (existingDates.has(t.effectiveFrom)) continue;
    existingDates.add(t.effectiveFrom);
    toAdd.push(t);
  }
  return toAdd;
}

function normalizeOptionalMl(ml?: number): number | undefined {
  if (ml === undefined || ml === null) return undefined;
  if (!Number.isFinite(ml) || ml < 0 || ml > WATER_MAX_ML) {
    throw new Error(`Volume air (ml) harus antara 0 sampai ${WATER_MAX_ML} ml`);
  }
  return ml > 0 ? Math.round(ml * 10) / 10 : undefined;
}

function newLog(item: Item, date: string, meal: Meal,
  source: FoodLog['source'], importId?: string, groupId?: string): FoodLog {
  const now = Date.now();
  const { name, grams, kcal, p, c, f } = item;
  const ml = normalizeOptionalMl(item.ml);
  const cleanGroup = normalizeGroupName(item.group);
  return {
    id: crypto.randomUUID(),
    date,
    meal,
    name,
    grams,
    base: { grams, kcal, p, c, f, ...(ml !== undefined ? { ml } : {}) },
    source,
    ...(importId ? { importId } : {}),
    ...(cleanGroup ? { group: cleanGroup } : {}),
    ...(cleanGroup && groupId ? { groupId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export async function addManual(item: Item, date: string, meal: Meal): Promise<string> {
  const cleanGroup = normalizeGroupName(item.group);
  if (cleanGroup && cleanGroup.length > 80) throw new Error('Nama grup maksimal 80 karakter');
  let addedId = '';
  await db.transaction('rw', db.foodLogs, async () => {
    let groupId: string | undefined;
    if (cleanGroup) {
      const sameDateLogs = await db.foodLogs.where('date').equals(date).toArray();
      const sameMealLogs = sameDateLogs.filter((l) => l.meal === meal);
      groupId = resolveGroupForLog(sameMealLogs, cleanGroup).groupId;
    }
    const log = newLog(
      { ...item, ...(cleanGroup ? { group: cleanGroup } : { group: undefined }) },
      date,
      meal,
      'manual',
      undefined,
      groupId
    );
    addedId = log.id;
    await db.foodLogs.add(log);
  });
  return addedId;
}

export const changeGrams = (id: string, grams: number) => {
  if (!(grams > 0 && Number.isFinite(grams))) throw new Error('Gramasi harus lebih dari 0');
  return db.foodLogs.update(id, { grams, updatedAt: Date.now() });
};

export const updatePortion = (id: string, grams: number, meal: Meal) => {
  if (!(grams > 0 && Number.isFinite(grams))) throw new Error('Gramasi harus lebih dari 0');
  return db.foodLogs.update(id, { grams, meal, updatedAt: Date.now() });
};

export async function correctLog(id: string, item: Item, meal: Meal): Promise<void> {
  const { name, grams, kcal, p, c, f } = item;
  if (!(grams > 0) || [grams, kcal, p, c, f].some(n => !Number.isFinite(n) || n < 0))
    throw new Error('Angka tidak valid');
  const ml = normalizeOptionalMl(item.ml);
  const cleanGroup = normalizeGroupName(item.group);
  if (cleanGroup && cleanGroup.length > 80) throw new Error('Nama grup maksimal 80 karakter');
  await db.transaction('rw', db.foodLogs, async () => {
    const current = await db.foodLogs.get(id);
    if (!current) throw new Error('Catatan tidak ditemukan');
    const sameDateLogs = await db.foodLogs.where('date').equals(current.date).toArray();
    const sameMealLogs = sameDateLogs.filter((l) => l.meal === meal);
    const resolved = resolveGroupForLog(sameMealLogs, cleanGroup, current);
    await db.foodLogs.update(id, {
      name,
      meal,
      grams,
      base: { grams, kcal, p, c, f, ...(ml !== undefined ? { ml } : {}) },
      group: resolved.group,
      groupId: resolved.groupId,
      updatedAt: Date.now(),
    });
  });
}

export const ungroupLog = (id: string) =>
  db.foodLogs.update(id, { group: undefined, groupId: undefined, updatedAt: Date.now() });

export async function groupLogs(logs: FoodLog[], groupName: string): Promise<string> {
  const clean = groupName.trim();
  if (!clean) throw new Error('Nama grup wajib diisi');
  if (clean.length > 80) throw new Error('Nama grup maksimal 80 karakter');
  if (logs.length < 2) throw new Error('Pilih minimal 2 item untuk digabungkan');
  const gid = crypto.randomUUID();
  const now = Date.now();
  await db.transaction('rw', db.foodLogs, async () => {
    await Promise.all(
      logs.map(l =>
        db.foodLogs.update(l.id, { group: clean, groupId: gid, updatedAt: now })
      )
    );
  });
  return gid;
}

export async function scaleGroup(
  logs: FoodLog[],
  factor: number,
  options?: { resetToBase?: boolean; newName?: string }
): Promise<void> {
  if (!logs.length) throw new Error('Grup kosong');
  if (!options?.resetToBase && !(factor > 0 && Number.isFinite(factor))) {
    throw new Error('Faktor porsi harus lebih dari 0');
  }
  const cleanName = options?.newName !== undefined ? options.newName.trim() : undefined;
  if (cleanName !== undefined && !cleanName) throw new Error('Nama grup tidak boleh kosong');
  if (cleanName !== undefined && cleanName.length > 80) throw new Error('Nama grup maksimal 80 karakter');

  const now = Date.now();
  await db.transaction('rw', db.foodLogs, async () => {
    await Promise.all(
      logs.map(l => {
        const nextGrams = options?.resetToBase
          ? l.base.grams
          : Math.max(0.1, l.grams * factor);
        return db.foodLogs.update(l.id, {
          grams: nextGrams,
          ...(cleanName !== undefined ? { group: cleanName } : {}),
          updatedAt: now,
        });
      })
    );
  });
}

export async function saveFavorite(
  name: string,
  base: Macro & { grams: number; ml?: number },
  items?: FavoriteItem[]
): Promise<string> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Nama favorit tidak boleh kosong');
  if (cleanName.length > 80) throw new Error('Nama favorit maksimal 80 karakter');
  const { grams, kcal, p, c, f } = base;
  if (!(grams > 0) || [grams, kcal, p, c, f].some(v => !Number.isFinite(v) || v < 0))
    throw new Error('Angka gizi tidak valid');
  const baseMl = normalizeOptionalMl(base.ml);

  let cleanItems: FavoriteItem[] | undefined;
  if (items !== undefined) {
    if (!items.length) throw new Error('Grup favorit minimal memiliki 1 komponen');
    cleanItems = items.map(it => {
      const itName = it.name.trim();
      if (!itName) throw new Error('Nama komponen favorit tidak boleh kosong');
      if (itName.length > 80) throw new Error('Nama komponen favorit maksimal 80 karakter');
      const b = it.base;
      if (!(b.grams > 0) || [b.grams, b.kcal, b.p, b.c, b.f].some(v => !Number.isFinite(v) || v < 0))
        throw new Error('Angka gizi komponen tidak valid');
      const compMl = normalizeOptionalMl(b.ml);
      return {
        name: itName,
        base: {
          grams: b.grams,
          kcal: b.kcal,
          p: b.p,
          c: b.c,
          f: b.f,
          ...(compMl !== undefined ? { ml: compMl } : {}),
        },
      };
    });
  }

  const key = groupKey(cleanName);
  const existing = (await db.favorites.toArray()).find(
    fav => groupKey(fav.name) === key
  );
  const id = existing?.id ?? crypto.randomUUID();
  await db.favorites.put({
    id,
    name: cleanName,
    base: { grams, kcal, p, c, f, ...(baseMl !== undefined ? { ml: baseMl } : {}) },
    ...(cleanItems ? { items: cleanItems } : {}),
  });
  return id;
}

export const deleteFavorite = (id: string) => db.favorites.delete(id);

export async function addFromFavorite(
  fav: FavoriteFood,
  grams: number,
  date: string,
  meal: Meal
): Promise<void> {
  if (!(grams > 0 && Number.isFinite(grams))) throw new Error('Gramasi harus lebih dari 0');
  const now = Date.now();

  if (fav.items && fav.items.length > 0) {
    if (!(fav.base.grams > 0 && Number.isFinite(fav.base.grams)))
      throw new Error('Gramasi acuan favorit tidak valid');
    const ratio = grams / fav.base.grams;
    const gid = crypto.randomUUID();
    const logs: FoodLog[] = fav.items.map((comp, idx) => ({
      id: crypto.randomUUID(),
      date,
      meal,
      name: comp.name,
      grams: comp.base.grams * ratio,
      base: { ...comp.base },
      source: 'manual',
      group: fav.name,
      groupId: gid,
      createdAt: now + idx,
      updatedAt: now + idx,
    }));
    await db.transaction('rw', db.foodLogs, async () => {
      await db.foodLogs.bulkAdd(logs);
    });
    return;
  }

  await db.foodLogs.add({
    id: crypto.randomUUID(),
    date,
    meal,
    name: fav.name,
    grams,
    base: { ...fav.base },
    source: 'manual',
    createdAt: now,
    updatedAt: now,
  });
}

export async function moveLogs(
  logs: FoodLog[],
  targetDate: string,
  targetMeal: Meal,
  options?: { detachGroup?: boolean }
): Promise<void> {
  if (!logs.length) throw new Error('Pilih minimal satu item');
  dateSchema.parse(targetDate);
  const now = Date.now();
  await db.transaction('rw', db.foodLogs, async () => {
    await Promise.all(
      logs.map(l =>
        db.foodLogs.update(l.id, {
          date: targetDate,
          meal: targetMeal,
          updatedAt: now,
          ...(options?.detachGroup ? { group: undefined, groupId: undefined } : {}),
        })
      )
    );
  });
}

export async function saveWeight(kg: number, date = localDate()): Promise<void> {
  dateSchema.parse(date);
  if (!(Number.isFinite(kg) && kg >= 20 && kg <= 400)) {
    throw new Error('Berat badan harus antara 20 sampai 400 kg');
  }
  await db.weights.put({
    date,
    kg: Math.round(kg * 10) / 10,
    updatedAt: Date.now(),
  });
}

export const deleteWeight = (date: string) => db.weights.delete(date);

export const WATER_TARGET_SETTING_KEY = 'waterTargetMl';

export async function addWater(ml: number, date = localDate()): Promise<WaterEntry> {
  dateSchema.parse(date);
  if (!Number.isFinite(ml) || ml < WATER_MIN_ML || ml > WATER_MAX_ML) {
    throw new Error(`Jumlah air harus antara ${WATER_MIN_ML} sampai ${WATER_MAX_ML} ml.`);
  }
  const now = Date.now();
  const entry: WaterEntry = {
    id: crypto.randomUUID(),
    date,
    ml: Math.round(ml),
    createdAt: now,
    updatedAt: now,
  };
  await db.waters.add(entry);
  return entry;
}

export const deleteWater = (id: string) => db.waters.delete(id);

export const restoreWater = (entry: WaterEntry) => db.waters.put(entry);

export async function saveWaterTarget(ml: number): Promise<void> {
  if (!Number.isFinite(ml) || ml < WATER_MIN_TARGET_ML || ml > WATER_MAX_TARGET_ML) {
    throw new Error(`Target hidrasi harus antara ${WATER_MIN_TARGET_ML} sampai ${WATER_MAX_TARGET_ML} ml.`);
  }
  await db.settings.put({
    key: WATER_TARGET_SETTING_KEY,
    value: Math.round(ml),
  });
}

export const FASTING_PLAN_SETTING_KEY = 'fastingPlan';

export async function saveFastingPlan(setting: FastingPlanSetting): Promise<void> {
  const plan: FastPlan =
    setting.plan === '16:8' ||
    setting.plan === '18:6' ||
    setting.plan === '20:4' ||
    setting.plan === 'custom'
      ? setting.plan
      : '16:8';
  const customHours = clampCustomHours(setting.customHours);
  await db.settings.put({
    key: FASTING_PLAN_SETTING_KEY,
    value: { plan, customHours },
  });
}

export async function startFast(
  plan: FastPlan,
  customHours?: number,
  startedAt = Date.now()
): Promise<FastEntry> {
  if (plan === 'custom') {
    if (
      customHours === undefined ||
      !Number.isFinite(customHours) ||
      customHours < FAST_MIN_HOURS ||
      customHours > FAST_MAX_HOURS_DECIMAL + 1e-4
    ) {
      throw new Error('Durasi puasa kustom harus antara 1 jam sampai 23 jam 59 menit.');
    }
  }
  const rangeErr = validateFastRange(startedAt, null, { maxNow: Date.now() });
  if (rangeErr) throw new Error(rangeErr);

  const fastHours = resolveFastHours(plan, customHours);
  const now = Date.now();
  const entry: FastEntry = {
    id: crypto.randomUUID(),
    startedAt,
    endedAt: null,
    plan,
    fastHours,
    updatedAt: now,
  };

  await db.transaction('rw', db.fasts, async () => {
    const existingActive = await db.fasts.filter((f) => f.endedAt === null).first();
    if (existingActive) {
      throw new Error('Masih ada puasa yang sedang berjalan. Akhiri dulu sebelum memulai yang baru.');
    }
    await db.fasts.add(entry);
  });
  return entry;
}

export async function endFast(id: string, endedAt = Date.now()): Promise<void> {
  await db.transaction('rw', db.fasts, async () => {
    const current = await db.fasts.get(id);
    if (!current) throw new Error('Catatan puasa tidak ditemukan.');
    const rangeErr = validateFastRange(current.startedAt, endedAt);
    if (rangeErr) throw new Error(rangeErr);
    await db.fasts.update(id, { endedAt, updatedAt: Date.now() });
  });
}

export async function updateFast(
  id: string,
  patch: {
    startedAt: number;
    endedAt: number | null;
    plan?: FastPlan;
    fastHours?: number;
  }
): Promise<void> {
  const maxNow = patch.endedAt === null ? Date.now() : undefined;
  const rangeErr = validateFastRange(patch.startedAt, patch.endedAt, { maxNow });
  if (rangeErr) throw new Error(rangeErr);

  await db.transaction('rw', db.fasts, async () => {
    const current = await db.fasts.get(id);
    if (!current) throw new Error('Catatan puasa tidak ditemukan.');

    if (patch.endedAt === null && current.endedAt !== null) {
      const otherActive = await db.fasts
        .filter((f) => f.endedAt === null && f.id !== id)
        .first();
      if (otherActive) {
        throw new Error('Sudah ada puasa aktif lain. Tidak boleh ada dua puasa aktif.');
      }
    }

    const nextPlan = patch.plan ?? current.plan;
    let nextHours = current.fastHours;
    if (patch.plan !== undefined || patch.fastHours !== undefined) {
      if (nextPlan === 'custom') {
        const h = patch.fastHours ?? current.fastHours;
        if (!Number.isFinite(h) || h < FAST_MIN_HOURS || h > FAST_MAX_HOURS_DECIMAL + 1e-4) {
          throw new Error('Durasi puasa kustom harus antara 1 jam sampai 23 jam 59 menit.');
        }
        nextHours = clampCustomHours(h);
      } else {
        nextHours = resolveFastHours(nextPlan);
      }
    }

    await db.fasts.update(id, {
      startedAt: patch.startedAt,
      endedAt: patch.endedAt,
      plan: nextPlan,
      fastHours: nextHours,
      updatedAt: Date.now(),
    });
  });
}

export const deleteFast = (id: string) => db.fasts.delete(id);

export const copyLogsToDate = (
  logs: FoodLog[],
  targetDate: string,
  targetMeal: Meal
) => {
  if (!logs.length) throw new Error('Pilih minimal satu item');
  const now = Date.now();
  const groupIdMap = new Map<string, string>();
  const copies: FoodLog[] = logs.map((log, idx) => {
    const cleanGroup = normalizeGroupName(log.group);
    let nextGroupId: string | undefined;
    if (cleanGroup && log.groupId) {
      nextGroupId = groupIdMap.get(log.groupId);
      if (!nextGroupId) {
        nextGroupId = crypto.randomUUID();
        groupIdMap.set(log.groupId, nextGroupId);
      }
    }
    return {
      id: crypto.randomUUID(),
      date: targetDate,
      meal: targetMeal,
      name: log.name,
      grams: log.grams,
      base: { ...log.base },
      source: 'manual',
      ...(cleanGroup ? { group: cleanGroup } : {}),
      ...(nextGroupId ? { groupId: nextGroupId } : {}),
      createdAt: now + idx,
      updatedAt: now + idx,
    };
  });
  return db.foodLogs.bulkAdd(copies);
};

export async function isDuplicate(original: Payload): Promise<boolean> {
  const hash = await hashPayload(original);
  const records = await db.importHistory.where('hash').equals(hash).toArray();
  for (const r of records)
    if (await db.foodLogs.where('importId').equals(r.id).count()) return true;
  return false;
}

export async function saveImport(original: Payload, edited: Payload, raw: string) {
  if (!edited.items.length) throw new Error('Pilih minimal satu item');
  const hash = await hashPayload(original); // di luar transaksi Dexie
  const importId = crypto.randomUUID();
  const groupIds = new Map<string, string>();
  const logsToAdd = edited.items.map(i => {
    const cleanGroup = normalizeGroupName(i.group);
    let gid: string | undefined;
    if (cleanGroup) {
      const key = groupKey(cleanGroup);
      gid = groupIds.get(key);
      if (!gid) {
        gid = crypto.randomUUID();
        groupIds.set(key, gid);
      }
    }
    return newLog(i, edited.date, edited.meal, 'ai-import', importId, gid);
  });
  await db.transaction('rw', db.foodLogs, db.importHistory, async () => {
    await db.foodLogs.bulkAdd(logsToAdd);
    await db.importHistory.add({ id: importId, hash, importedAt: Date.now(), raw });
  });
}

const n = z.number().finite().min(0);
const baseSchema = z.object({
  grams: n.positive(),
  kcal: n,
  p: n,
  c: n,
  f: n,
  ml: n.max(WATER_MAX_ML).optional(),
});
const backupBaseFields = {
  app: z.literal('pencatat-kalori'),
  exportedAt: z.string(),
  foodLogs: z.array(z.object({
    id: z.string(), date: dateSchema, meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
    name: z.string(), grams: n.positive(),
    base: baseSchema,
    source: z.enum(['ai-import', 'manual']), importId: z.string().optional(),
    group: z.string().trim().min(1).max(80).optional(),
    groupId: z.string().min(1).optional(),
    createdAt: n, updatedAt: n,
  })),
  dailyTargets: z.array(z.object({
    effectiveFrom: dateSchema, kcal: n, proteinG: n, carbsG: n, fatG: n,
  })),
  importHistory: z.array(z.object({ id: z.string(), hash: z.string(), importedAt: n, raw: z.string() })),
};

const favoriteItemSchema = z.object({
  name: z.string().trim().min(1).max(80),
  base: baseSchema,
});

const favoriteSchemaV3 = z.object({
  id: z.string(),
  name: z.string().trim().min(1).max(80),
  base: baseSchema,
  items: z.array(favoriteItemSchema).min(1).optional(),
});

const weightSchema = z.object({
  date: dateSchema,
  kg: z.number().finite().min(20).max(400),
  updatedAt: n,
});

const fastSchema = z.object({
  id: z.string().min(1),
  startedAt: n,
  endedAt: n.nullable(),
  plan: z.enum(['16:8', '18:6', '20:4', 'custom']),
  fastHours: z.number().finite().min(1).lt(24),
  updatedAt: n,
});

const waterSchema = z.object({
  id: z.string().min(1),
  date: dateSchema,
  ml: z.number().finite().min(WATER_MIN_ML).max(WATER_MAX_ML),
  createdAt: n,
  updatedAt: n,
});

const waterTargetSchema = z.number().finite().min(WATER_MIN_TARGET_ML).max(WATER_MAX_TARGET_ML);

const backupSchema = z.discriminatedUnion('schemaVersion', [
  z.object({
    ...backupBaseFields,
    schemaVersion: z.literal(1),
  }),
  z.object({
    ...backupBaseFields,
    schemaVersion: z.literal(2),
    favorites: z.array(z.object({
      id: z.string(),
      name: z.string().trim().min(1).max(80),
      base: baseSchema,
    })),
  }),
  z.object({
    ...backupBaseFields,
    schemaVersion: z.literal(3),
    favorites: z.array(favoriteSchemaV3),
  }),
  z.object({
    ...backupBaseFields,
    schemaVersion: z.literal(4),
    favorites: z.array(favoriteSchemaV3),
    weights: z.array(weightSchema),
  }),
  z.object({
    ...backupBaseFields,
    schemaVersion: z.literal(5),
    favorites: z.array(favoriteSchemaV3),
    weights: z.array(weightSchema),
    fasts: z.array(fastSchema),
  }),
  z.object({
    ...backupBaseFields,
    schemaVersion: z.literal(6),
    favorites: z.array(favoriteSchemaV3),
    weights: z.array(weightSchema),
    fasts: z.array(fastSchema),
    waters: z.array(waterSchema),
    waterTargetMl: waterTargetSchema.optional(),
  }),
]);

export async function exportBackup(): Promise<Blob> {
  const targetSetting = await db.settings.get(WATER_TARGET_SETTING_KEY);
  const waterTargetMl =
    targetSetting !== undefined ? normalizeWaterTarget(targetSetting.value) : WATER_DEFAULT_TARGET_ML;
  const data = {
    app: 'pencatat-kalori', schemaVersion: 6, exportedAt: new Date().toISOString(),
    foodLogs: await db.foodLogs.toArray(),
    dailyTargets: await db.dailyTargets.toArray(),
    importHistory: await db.importHistory.toArray(),
    favorites: await db.favorites.toArray(),
    weights: await db.weights.toArray(),
    fasts: await db.fasts.toArray(),
    waters: await db.waters.toArray(),
    waterTargetMl,
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function restoreBackup(text: string, mode: 'merge' | 'replace') {
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(text);
  } catch {
    throw new Error('File backup rusak atau bukan format JSON yang valid.');
  }
  const parsed = backupSchema.safeParse(rawJson); // gagal = database tidak disentuh
  if (!parsed.success) {
    throw new Error('Format file backup tidak sesuai dengan Pencatat Kalori (versi 1–6).');
  }
  const data = parsed.data;
  await db.transaction(
    'rw',
    [db.foodLogs, db.dailyTargets, db.importHistory, db.favorites, db.weights, db.fasts, db.waters, db.settings],
    async () => {
      if (mode === 'replace') {
        await Promise.all([
          db.foodLogs.clear(),
          db.dailyTargets.clear(),
          db.importHistory.clear(),
          db.favorites.clear(),
          db.weights.clear(),
          db.fasts.clear(),
          db.waters.clear(),
        ]);
      }
      const logs = data.foodLogs as FoodLog[];
      const old = await db.foodLogs.bulkGet(logs.map(l => l.id));
      await db.foodLogs.bulkPut(logs.filter((l, i) => !old[i] || l.updatedAt > old[i]!.updatedAt));
      if (mode === 'replace') {
        await db.dailyTargets.bulkPut(data.dailyTargets as never);
      } else {
        const existingTargets = await db.dailyTargets.toArray();
        const targetsToAdd = selectTargetsForMerge(existingTargets, data.dailyTargets);
        if (targetsToAdd.length > 0) {
          await db.dailyTargets.bulkPut(targetsToAdd as never);
        }
      }
      await db.importHistory.bulkPut(data.importHistory as never);
      if (
        data.schemaVersion === 2 ||
        data.schemaVersion === 3 ||
        data.schemaVersion === 4 ||
        data.schemaVersion === 5 ||
        data.schemaVersion === 6
      ) {
        if (mode === 'replace') {
          await db.favorites.bulkPut(data.favorites as FavoriteFood[]);
        } else {
          const existingFavs = await db.favorites.toArray();
          const favsToAdd = selectFavoritesForMerge(existingFavs, data.favorites as FavoriteFood[]);
          if (favsToAdd.length > 0) {
            await db.favorites.bulkPut(favsToAdd);
          }
        }
      }
      if (data.schemaVersion === 4 || data.schemaVersion === 5 || data.schemaVersion === 6) {
        const incoming = data.weights as WeightEntry[];
        const oldWeights = await db.weights.bulkGet(incoming.map(w => w.date));
        await db.weights.bulkPut(
          incoming.filter((w, i) => !oldWeights[i] || w.updatedAt > oldWeights[i]!.updatedAt)
        );
      }
      if (data.schemaVersion === 5 || data.schemaVersion === 6) {
        const incomingFasts = data.fasts as FastEntry[];
        if (mode === 'replace') {
          await db.fasts.bulkPut(incomingFasts);
        } else {
          const existingFasts = await db.fasts.toArray();
          const fastsToPut = selectFastsForMerge(existingFasts, incomingFasts);
          if (fastsToPut.length > 0) {
            await db.fasts.bulkPut(fastsToPut);
          }
        }
      }
      if (data.schemaVersion === 6) {
        const incomingWaters = data.waters as WaterEntry[];
        if (mode === 'replace') {
          await db.waters.bulkPut(incomingWaters);
        } else {
          const oldWaters = await db.waters.bulkGet(incomingWaters.map(w => w.id));
          await db.waters.bulkPut(
            incomingWaters.filter((w, i) => !oldWaters[i] || w.updatedAt > oldWaters[i]!.updatedAt)
          );
        }
        if (data.waterTargetMl !== undefined) {
          await db.settings.put({
            key: WATER_TARGET_SETTING_KEY,
            value: Math.round(data.waterTargetMl),
          });
        }
      }
    }
  );
}
