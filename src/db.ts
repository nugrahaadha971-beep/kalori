import Dexie, { type Table } from 'dexie';
import type { FoodLog, DailyTarget, ImportRecord, FavoriteFood } from './types';

class AppDB extends Dexie {
  foodLogs!: Table<FoodLog, string>;
  dailyTargets!: Table<DailyTarget, string>;
  importHistory!: Table<ImportRecord, string>;
  favorites!: Table<FavoriteFood, string>;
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
  }
}
export const db = new AppDB();
