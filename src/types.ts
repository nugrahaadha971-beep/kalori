export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export interface Macro { kcal: number; p: number; c: number; f: number }
export interface Item extends Macro { name: string; grams: number; group?: string; ml?: number }
export interface Payload { v: 1; date: string; meal: Meal; items: Item[]; note?: string }
export interface FoodLog {
  id: string; date: string; meal: Meal; name: string; grams: number;
  base: Macro & { grams: number; ml?: number };
  source: 'ai-import' | 'manual'; importId?: string;
  group?: string; groupId?: string;
  createdAt: number; updatedAt: number;
}
export interface DailyTarget {
  effectiveFrom: string; kcal: number; proteinG: number; carbsG: number; fatG: number;
}
export interface ImportRecord { id: string; hash: string; importedAt: number; raw: string }
export interface FavoriteItem {
  name: string;
  base: Macro & { grams: number; ml?: number };
}
export interface FavoriteFood {
  id: string;
  name: string;
  base: Macro & { grams: number; ml?: number };
  items?: FavoriteItem[];
}
export interface WeightEntry {
  date: string;
  kg: number;
  updatedAt: number;
}
export interface WaterEntry {
  id: string;
  date: string;
  ml: number;
  createdAt: number;
  updatedAt: number;
}
export type FastPlan = '16:8' | '18:6' | '20:4' | 'custom';
export interface FastEntry {
  id: string;
  startedAt: number;
  endedAt: number | null;
  plan: FastPlan;
  fastHours: number;
  updatedAt: number;
}
export interface FastingPlanSetting {
  plan: FastPlan;
  customHours: number;
}
export interface SettingEntry {
  key: string;
  value: unknown;
}

