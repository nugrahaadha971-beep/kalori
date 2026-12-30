import { z } from 'zod';
import { db } from './db';
import { dateSchema, hashPayload } from './lib';
import type { Payload, Item, Meal, FoodLog, Macro, FavoriteFood } from './types';

function normalizeGroupName(group?: string): string | undefined {
  const clean = group?.trim();
  return clean ? clean : undefined;
}

function groupKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function newLog(item: Item, date: string, meal: Meal,
  source: FoodLog['source'], importId?: string, groupId?: string): FoodLog {
  const now = Date.now();
  const { name, grams, kcal, p, c, f } = item;
  const cleanGroup = normalizeGroupName(item.group);
  return {
    id: crypto.randomUUID(),
    date,
    meal,
    name,
    grams,
    base: { grams, kcal, p, c, f },
    source,
    ...(importId ? { importId } : {}),
    ...(cleanGroup ? { group: cleanGroup } : {}),
    ...(cleanGroup && groupId ? { groupId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export const addManual = (item: Item, date: string, meal: Meal) =>
  db.foodLogs.add(newLog(item, date, meal, 'manual'));

export const changeGrams = (id: string, grams: number) => {
  if (!(grams > 0 && Number.isFinite(grams))) throw new Error('Gramasi harus lebih dari 0');
  return db.foodLogs.update(id, { grams, updatedAt: Date.now() });
};

export const updatePortion = (id: string, grams: number, meal: Meal) => {
  if (!(grams > 0 && Number.isFinite(grams))) throw new Error('Gramasi harus lebih dari 0');
  return db.foodLogs.update(id, { grams, meal, updatedAt: Date.now() });
};

export const correctLog = (id: string, item: Item, meal: Meal) => {
  const { name, grams, kcal, p, c, f } = item;
  if (!(grams > 0) || [grams, kcal, p, c, f].some(n => !Number.isFinite(n) || n < 0))
    throw new Error('Angka tidak valid');
  const cleanGroup = normalizeGroupName(item.group);
  if (cleanGroup && cleanGroup.length > 80) throw new Error('Nama grup maksimal 80 karakter');
  return db.foodLogs.update(id, {
    name,
    meal,
    grams,
    base: { grams, kcal, p, c, f },
    ...(cleanGroup ? { group: cleanGroup } : { group: undefined, groupId: undefined }),
    updatedAt: Date.now(),
  });
};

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
  base: Macro & { grams: number }
): Promise<string> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Nama favorit tidak boleh kosong');
  if (cleanName.length > 80) throw new Error('Nama favorit maksimal 80 karakter');
  const { grams, kcal, p, c, f } = base;
  if (!(grams > 0) || [grams, kcal, p, c, f].some(v => !Number.isFinite(v) || v < 0))
    throw new Error('Angka gizi tidak valid');

  const key = groupKey(cleanName);
  const existing = (await db.favorites.toArray()).find(
    fav => groupKey(fav.name) === key
  );
  const id = existing?.id ?? crypto.randomUUID();
  await db.favorites.put({
    id,
    name: cleanName,
    base: { grams, kcal, p, c, f },
  });
  return id;
}

export const deleteFavorite = (id: string) => db.favorites.delete(id);

export const addFromFavorite = (
  fav: FavoriteFood,
  grams: number,
  date: string,
  meal: Meal
) => {
  if (!(grams > 0 && Number.isFinite(grams))) throw new Error('Gramasi harus lebih dari 0');
  const now = Date.now();
  return db.foodLogs.add({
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
};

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
const baseSchema = z.object({ grams: n.positive(), kcal: n, p: n, c: n, f: n });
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
]);

export async function exportBackup(): Promise<Blob> {
  const data = {
    app: 'pencatat-kalori', schemaVersion: 2, exportedAt: new Date().toISOString(),
    foodLogs: await db.foodLogs.toArray(),
    dailyTargets: await db.dailyTargets.toArray(),
    importHistory: await db.importHistory.toArray(),
    favorites: await db.favorites.toArray(),
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function restoreBackup(text: string, mode: 'merge' | 'replace') {
  const data = backupSchema.parse(JSON.parse(text)); // gagal = database tidak disentuh
  await db.transaction('rw', db.foodLogs, db.dailyTargets, db.importHistory, db.favorites, async () => {
    if (mode === 'replace') {
      await Promise.all([
        db.foodLogs.clear(),
        db.dailyTargets.clear(),
        db.importHistory.clear(),
        db.favorites.clear(),
      ]);
    }
    const logs = data.foodLogs as FoodLog[];
    const old = await db.foodLogs.bulkGet(logs.map(l => l.id));
    await db.foodLogs.bulkPut(logs.filter((l, i) => !old[i] || l.updatedAt > old[i]!.updatedAt));
    await db.dailyTargets.bulkPut(data.dailyTargets as never);
    await db.importHistory.bulkPut(data.importHistory as never);
    if (data.schemaVersion === 2) {
      await db.favorites.bulkPut(data.favorites as FavoriteFood[]);
    }
  });
}
