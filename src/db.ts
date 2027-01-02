import Dexie, { type Table } from 'dexie';
import type {
  FoodLog,
  DailyTarget,
  ImportRecord,
  FavoriteFood,
  WeightEntry,
  FastEntry,
  SettingEntry,
  WaterEntry,
} from './types';

class AppDB extends Dexie {
  foodLogs!: Table<FoodLog, string>;
  dailyTargets!: Table<DailyTarget, string>;
  importHistory!: Table<ImportRecord, string>;
  favorites!: Table<FavoriteFood, string>;
  weights!: Table<WeightEntry, string>;
  fasts!: Table<FastEntry, string>;
  settings!: Table<SettingEntry, string>;
  waters!: Table<WaterEntry, string>;
  constructor() {
    super('pencatat-kalori');
    this.version(1).stores({
      foodLogs: 'id, date, importId, createdAt',
      dailyTargets: 'effectiveFrom',
      importHistory: 'id, hash, importedAt',
    });
    this.version(2).stores({
      foodLogs: 'id, date, importId, createdAt',
      dailyTargets: 'effectiveFrom',
      importHistory: 'id, hash, importedAt',
      favorites: 'id, name',
    });
    this.version(3).stores({
      foodLogs: 'id, date, importId, createdAt',
      dailyTargets: 'effectiveFrom',
      importHistory: 'id, hash, importedAt',
      favorites: 'id, name',
      weights: 'date',
    });
    this.version(4).stores({
      foodLogs: 'id, date, importId, createdAt',
      dailyTargets: 'effectiveFrom',
      importHistory: 'id, hash, importedAt',
      favorites: 'id, name',
      weights: 'date',
      fasts: 'id, startedAt, endedAt',
      settings: 'key',
    });
    this.version(5).stores({
      foodLogs: 'id, date, importId, createdAt',
      dailyTargets: 'effectiveFrom',
      importHistory: 'id, hash, importedAt',
      favorites: 'id, name',
      weights: 'date',
      fasts: 'id, startedAt, endedAt',
      settings: 'key',
      waters: 'id, date, createdAt',
    });
  }
}
export const db = new AppDB();
