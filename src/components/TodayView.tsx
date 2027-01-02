import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cookie,
  Copy,
  Download,
  Droplet,
  Drumstick,
  Flame,
  Layers,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Sun,
  Sunrise,
  Trash2,
  Undo2,
  Wheat,
  X,
} from 'lucide-react';
import { db } from '../db';
import { WATER_MAX_ML, localDate, nutrition, targetFor, total, warnings, waterFromLog } from '../lib';
import {
  addFromFavorite,
  addManual,
  changeGrams,
  copyLogsToDate,
  correctLog,
  deleteFavorite,
  exportBackup,
  groupLogs,
  moveLogs,
  normalizeGroupKey,
  recordBackupNow,
  restoreWater,
  saveFavorite,
  scaleGroup,
  shouldShowBackupReminder,
  snoozeBackupReminder,
  ungroupLog,
  updatePortion,
} from '../repo';
import type { FavoriteFood, FavoriteItem, FoodLog, Item, Macro, Meal, WaterEntry } from '../types';
import {
  MEAL_LABELS,
  MEAL_ORDER,
  fmtDateFull,
  fmtDateShort,
  fmtGram,
  fmtKcal,
  fmtNumInput,
  formatFoodTitleWithPortion,
  formatPortionMultiplier,
  portionCount,
  shiftDate,
  stepPortionDown,
  stepPortionUp,
} from '../ui';
import { useBackClose } from '../useBackStack';

import { FastingCard } from './FastingCard';
import { HydrationCard } from './HydrationCard';
import { ImportView } from './ImportView';

interface TodayViewProps {
  selectedDate: string;
  onDateChange: (date: string) => void;
  onGoToSettings: () => void;
  sharedImport?: { text: string; seq: number } | null;
  onClearSharedImport?: () => void;
  onManualCopy: (title: string, text: string) => void;
}

interface EditorState {
  mode: 'create' | 'edit';
  createTab: 'manual' | 'favorite' | 'ai';
  editTab: 'portion' | 'correct';
  log?: FoodLog;
  name: string;
  group: string;
  meal: Meal;
  grams: string;
  kcal: string;
  p: string;
  c: string;
  f: string;
  ml: string;
}

interface CopyPreviewState {
  meal: Meal;
  items: { log: FoodLog; checked: boolean }[];
}

interface MergeModalState {
  meal: Meal;
  groupName: string;
  selectedIds: string[];
  error: string | null;
}

interface GroupModalState {
  groupId: string;
  groupName: string;
  logs: FoodLog[];
  currentTotalGrams: number;
  targetTotalGrams: string;
  rename: string;
  resetToBase: boolean;
  error: string | null;
}

interface MoveModalState {
  label: string;
  logs: FoodLog[];
  sourceDate: string;
  sourceMeal: Meal;
  targetDate: string;
  targetMeal: Meal;
  detachGroup: boolean;
  error: string | null;
}

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

type MealEntry =
  | { kind: 'single'; log: FoodLog }
  | {
      kind: 'group';
      groupId: string;
      groupName: string;
      logs: FoodLog[];
      totalGrams: number;
      macros: Macro;
    };

function buildMealEntries(mealLogs: FoodLog[]): MealEntry[] {
  const entries: MealEntry[] = [];
  const groupIndex = new Map<string, number>();

  for (const log of mealLogs) {
    const cleanGroup = log.group?.trim();
    if (log.groupId && cleanGroup) {
      const existingIdx = groupIndex.get(log.groupId);
      if (existingIdx !== undefined) {
        const entry = entries[existingIdx];
        if (entry.kind === 'group') {
          entry.logs.push(log);
          entry.totalGrams += log.grams;
          entry.macros = total([entry.macros, nutrition(log)]);
        }
      } else {
        groupIndex.set(log.groupId, entries.length);
        entries.push({
          kind: 'group',
          groupId: log.groupId,
          groupName: cleanGroup,
          logs: [log],
          totalGrams: log.grams,
          macros: nutrition(log),
        });
      }
    } else {
      entries.push({ kind: 'single', log });
    }
  }
  return entries;
}

function parseNum(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (normalized === '') return NaN;
  return Number(normalized);
}

export function TodayView({
  selectedDate,
  onDateChange,
  onGoToSettings,
  sharedImport = null,
  onClearSharedImport,
  onManualCopy,
}: TodayViewProps) {
  const today = localDate();
  const yesterday = shiftDate(selectedDate, -1);

  const logs = useLiveQuery(
    () => db.foodLogs.where('date').equals(selectedDate).toArray(),
    [selectedDate]
  );
  const yesterdayLogs = useLiveQuery(
    () => db.foodLogs.where('date').equals(yesterday).toArray(),
    [yesterday]
  );
  const targets = useLiveQuery(() => db.dailyTargets.toArray(), []);
  const favorites = useLiveQuery(() => db.favorites.orderBy('name').toArray(), []);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [aiTabVisited, setAiTabVisited] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [favMessage, setFavMessage] = useState<string | null>(null);
  const [favSearch, setFavSearch] = useState('');
  const [selectedFavId, setSelectedFavId] = useState<string | null>(null);
  const [copyPreview, setCopyPreview] = useState<CopyPreviewState | null>(null);
  const [mergeModal, setMergeModal] = useState<MergeModalState | null>(null);
  const oldestLog = useLiveQuery(() => db.foodLogs.orderBy('createdAt').first(), []);
  const [groupModal, setGroupModal] = useState<GroupModalState | null>(null);
  const [moveModal, setMoveModal] = useState<MoveModalState | null>(null);
  const [reminderTick, setReminderTick] = useState(0);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [undoState, setUndoState] = useState<
    | { kind: 'delete' | 'move'; label: string; logs: FoodLog[] }
    | { kind: 'water'; label: string; water: WaterEntry }
    | null
  >(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [saving, setSaving] = useState(false);

  const openImportPanel = useCallback(() => {
    setImportOpen(true);
  }, []);

  const closeImportPanel = useCallback(() => {
    setImportOpen(false);
    onClearSharedImport?.();
  }, [onClearSharedImport]);

  useEffect(() => {
    if (!sharedImport) return;
    openImportPanel();
  }, [sharedImport?.seq, openImportPanel]);

  useBackClose(editor !== null, () => setEditor(null));
  useBackClose(groupModal !== null, () => setGroupModal(null));
  useBackClose(mergeModal !== null, () => setMergeModal(null));
  useBackClose(copyPreview !== null, () => setCopyPreview(null));
  useBackClose(moveModal !== null, () => setMoveModal(null));
  useBackClose(importOpen, closeImportPanel);
  useBackClose(confirmDialog !== null, () => setConfirmDialog(null));

  const backupReminder = useMemo(
    () => shouldShowBackupReminder(oldestLog?.createdAt ?? null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [oldestLog?.createdAt, reminderTick]
  );

  useEffect(() => {
    if (!undoState) return;
    const t = window.setTimeout(() => setUndoState(null), 6500);
    return () => window.clearTimeout(t);
  }, [undoState]);

  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [statusNotice]);

  useEffect(() => {
    if (!favMessage) return;
    const t = window.setTimeout(() => setFavMessage(null), 3000);
    return () => window.clearTimeout(t);
  }, [favMessage]);

  const activeTarget = useMemo(
    () => targetFor(selectedDate, targets ?? []),
    [selectedDate, targets]
  );

  const dayMacros = useMemo(() => {
    const list = (logs ?? []).map((l) => nutrition(l));
    return total(list);
  }, [logs]);

  const grouped = useMemo(() => {
    const map: Record<Meal, FoodLog[]> = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snack: [],
    };
    for (const log of [...(logs ?? [])].sort((a, b) => a.createdAt - b.createdAt)) {
      map[log.meal].push(log);
    }
    return map;
  }, [logs]);

  const yesterdayGrouped = useMemo(() => {
    const map: Record<Meal, FoodLog[]> = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snack: [],
    };
    for (const log of [...(yesterdayLogs ?? [])].sort((a, b) => a.createdAt - b.createdAt)) {
      map[log.meal].push(log);
    }
    return map;
  }, [yesterdayLogs]);

  const filteredFavorites = useMemo(() => {
    const q = favSearch.trim().toLowerCase();
    const list = favorites ?? [];
    if (!q) return list;
    return list.filter((f) => f.name.toLowerCase().includes(q));
  }, [favorites, favSearch]);

  const selectedFavorite = useMemo<FavoriteFood | null>(() => {
    if (!selectedFavId) return null;
    return (favorites ?? []).find((f) => f.id === selectedFavId) ?? null;
  }, [favorites, selectedFavId]);

  const openCreate = (meal: Meal = 'breakfast', tab: 'manual' | 'favorite' | 'ai' = 'manual') => {
    setFormError(null);
    setFavMessage(null);
    setFavSearch('');
    setSelectedFavId(null);
    setAiTabVisited(tab === 'ai');
    setEditor({
      mode: 'create',
      createTab: tab,
      editTab: 'correct',
      name: '',
      group: '',
      meal,
      grams: '100',
      kcal: '',
      p: '0',
      c: '0',
      f: '0',
      ml: '',
    });
  };

  const openEdit = (log: FoodLog) => {
    const cur = nutrition(log);
    const curMl = waterFromLog(log);
    setFormError(null);
    setFavMessage(null);
    setAiTabVisited(false);
    setEditor({
      mode: 'edit',
      createTab: 'manual',
      editTab: 'portion',
      log,
      name: log.name,
      group: log.group ?? '',
      meal: log.meal,
      grams: fmtNumInput(log.grams),
      kcal: fmtNumInput(cur.kcal),
      p: fmtNumInput(cur.p),
      c: fmtNumInput(cur.c),
      f: fmtNumInput(cur.f),
      ml: curMl > 0 ? fmtNumInput(curMl) : '',
    });
  };

  const openGroupModal = (entry: Extract<MealEntry, { kind: 'group' }>) => {
    setGroupModal({
      groupId: entry.groupId,
      groupName: entry.groupName,
      logs: entry.logs,
      currentTotalGrams: entry.totalGrams,
      targetTotalGrams: fmtNumInput(entry.totalGrams),
      rename: entry.groupName,
      resetToBase: false,
      error: null,
    });
  };

  const openMergeModal = (meal: Meal) => {
    setMergeModal({
      meal,
      groupName: '',
      selectedIds: [],
      error: null,
    });
  };

  const openCopyFromYesterday = (meal: Meal) => {
    const yLogs = yesterdayGrouped[meal];
    if (yLogs.length === 0) return;
    setCopyPreview({
      meal,
      items: yLogs.map((log) => ({ log, checked: true })),
    });
  };

  const handleConfirmCopy = async () => {
    if (!copyPreview || saving) return;
    const picked = copyPreview.items.filter((i) => i.checked).map((i) => i.log);
    if (picked.length === 0) return;
    setSaving(true);
    try {
      await copyLogsToDate(picked, selectedDate, copyPreview.meal);
      setCopyPreview(null);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeModal || saving) return;
    const cleanName = mergeModal.groupName.trim();
    if (!cleanName) {
      setMergeModal({ ...mergeModal, error: 'Nama grup / hidangan wajib diisi.' });
      return;
    }
    if (cleanName.length > 80) {
      setMergeModal({ ...mergeModal, error: 'Nama grup maksimal 80 karakter.' });
      return;
    }
    const picked = grouped[mergeModal.meal].filter((l) =>
      mergeModal.selectedIds.includes(l.id)
    );
    if (picked.length < 2) {
      setMergeModal({ ...mergeModal, error: 'Pilih minimal 2 item untuk digabungkan.' });
      return;
    }
    setSaving(true);
    try {
      const gid = await groupLogs(picked, cleanName);
      setExpandedGroups((prev) => ({ ...prev, [gid]: true }));
      setMergeModal(null);
    } catch (err) {
      setMergeModal({
        ...mergeModal,
        error: err instanceof Error ? err.message : 'Gagal menggabungkan item.',
      });
    } finally {
      setSaving(false);
    }
  };

  const groupModalPreview = useMemo(() => {
    if (!groupModal) return null;
    if (groupModal.resetToBase) {
      const items = groupModal.logs.map((l) => ({
        log: l,
        nextGrams: l.base.grams,
        macros: { kcal: l.base.kcal, p: l.base.p, c: l.base.c, f: l.base.f },
      }));
      return {
        valid: true,
        factor: null as number | null,
        totalGrams: items.reduce((s, x) => s + x.nextGrams, 0),
        macros: total(items.map((x) => x.macros)),
        items,
      };
    }
    const target = parseNum(groupModal.targetTotalGrams);
    if (!(target > 0 && Number.isFinite(target)) || groupModal.currentTotalGrams <= 0) {
      return {
        valid: false,
        factor: null as number | null,
        totalGrams: 0,
        macros: { kcal: 0, p: 0, c: 0, f: 0 },
        items: [],
      };
    }
    const factor = target / groupModal.currentTotalGrams;
    const items = groupModal.logs.map((l) => {
      const nextGrams = Math.max(0.1, l.grams * factor);
      return {
        log: l,
        nextGrams,
        macros: nutrition({ ...l, grams: nextGrams }),
      };
    });
    return {
      valid: true,
      factor,
      totalGrams: items.reduce((s, x) => s + x.nextGrams, 0),
      macros: total(items.map((x) => x.macros)),
      items,
    };
  }, [groupModal]);

  const handleSaveGroupScale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupModal || saving) return;
    const cleanName = groupModal.rename.trim();
    if (!cleanName) {
      setGroupModal({ ...groupModal, error: 'Nama grup tidak boleh kosong.' });
      return;
    }
    if (cleanName.length > 80) {
      setGroupModal({ ...groupModal, error: 'Nama grup maksimal 80 karakter.' });
      return;
    }
    if (!groupModalPreview?.valid) {
      setGroupModal({ ...groupModal, error: 'Total berat baru harus lebih dari 0.' });
      return;
    }

    setSaving(true);
    try {
      await scaleGroup(
        groupModal.logs,
        groupModalPreview.factor ?? 1,
        {
          resetToBase: groupModal.resetToBase,
          newName: cleanName !== groupModal.groupName ? cleanName : undefined,
        }
      );
      setGroupModal(null);
    } catch (err) {
      setGroupModal({
        ...groupModal,
        error: err instanceof Error ? err.message : 'Gagal mengubah porsi grup.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGroup = async (entry: Extract<MealEntry, { kind: 'group' }>) => {
    const ids = entry.logs.map((l) => l.id);
    await db.foodLogs.bulkDelete(ids);
    setUndoState({ kind: 'delete', label: entry.groupName, logs: entry.logs });
  };

  const openMoveModal = (
    label: string,
    logsToMove: FoodLog[],
    sourceMeal: Meal,
    detachGroup: boolean
  ) => {
    if (!logsToMove.length) return;
    setMoveModal({
      label,
      logs: logsToMove,
      sourceDate: selectedDate,
      sourceMeal,
      targetDate: selectedDate,
      targetMeal: sourceMeal,
      detachGroup,
      error: null,
    });
  };

  const handleConfirmMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveModal || saving) return;
    if (!moveModal.targetDate) {
      setMoveModal({ ...moveModal, error: 'Pilih tanggal tujuan.' });
      return;
    }
    if (
      moveModal.targetDate === moveModal.sourceDate &&
      moveModal.targetMeal === moveModal.sourceMeal
    ) {
      setMoveModal({ ...moveModal, error: 'Pilih tanggal atau waktu makan yang berbeda.' });
      return;
    }
    setSaving(true);
    try {
      const snapshot = moveModal.logs.map((l) => ({ ...l }));
      await moveLogs(moveModal.logs, moveModal.targetDate, moveModal.targetMeal, {
        detachGroup: moveModal.detachGroup,
      });
      setUndoState({ kind: 'move', label: moveModal.label, logs: snapshot });
      setMoveModal(null);
      setEditor(null);
    } catch (err) {
      setMoveModal({
        ...moveModal,
        error: err instanceof Error ? err.message : 'Gagal memindahkan catatan.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickBackup = async () => {
    try {
      const blob = await exportBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pencatat-kalori-${today}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      recordBackupNow();
      setReminderTick((v) => v + 1);
      setStatusNotice(`Backup pencatat-kalori-${today}.json berhasil diunduh.`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Gagal membuat file backup.');
    }
  };

  const handleSnoozeBackup = () => {
    snoozeBackupReminder();
    setReminderTick((v) => v + 1);
  };

  const saveFavoriteWithConfirm = (
    name: string,
    base: Macro & { grams: number },
    items: FavoriteItem[] | undefined,
    onDone: () => void,
    onErr: (msg: string) => void
  ) => {
    const key = normalizeGroupKey(name);
    const existing = (favorites ?? []).find((fav) => normalizeGroupKey(fav.name) === key);
    const performSave = async () => {
      try {
        await saveFavorite(name, base, items);
        onDone();
      } catch (err) {
        onErr(err instanceof Error ? err.message : 'Gagal menyimpan favorit.');
      }
    };
    if (existing) {
      setConfirmDialog({
        title: 'Timpa favorit?',
        message: `Favorit "${existing.name}" sudah ada. Timpa angka gizinya dengan data terbaru ini?`,
        confirmLabel: 'Timpa',
        onConfirm: performSave,
      });
    } else {
      void performSave();
    }
  };

  const handleSaveGroupAsFavorite = (entry: Extract<MealEntry, { kind: 'group' }>) => {
    const items: FavoriteItem[] = entry.logs.map((l) => {
      const cur = nutrition(l);
      const curMl = waterFromLog(l);
      return {
        name: l.name,
        base: {
          grams: l.grams,
          kcal: cur.kcal,
          p: cur.p,
          c: cur.c,
          f: cur.f,
          ...(curMl > 0 ? { ml: curMl } : {}),
        },
      };
    });
    const totalGrams = items.reduce((sum, it) => sum + it.base.grams, 0);
    const totalMacros = total(items.map((it) => it.base));
    const totalMl = items.reduce((sum, it) => sum + (it.base.ml ?? 0), 0);
    saveFavoriteWithConfirm(
      entry.groupName,
      {
        grams: totalGrams,
        kcal: totalMacros.kcal,
        p: totalMacros.p,
        c: totalMacros.c,
        f: totalMacros.f,
        ...(totalMl > 0 ? { ml: totalMl } : {}),
      },
      items,
      () => setStatusNotice(`Grup "${entry.groupName}" tersimpan ke favorit.`),
      (msg) => setStatusNotice(msg)
    );
  };

  const handleSaveAsFavorite = () => {
    if (!editor || editor.mode !== 'edit' || !editor.log) return;
    setFormError(null);
    setFavMessage(null);
    if (editor.editTab === 'portion') {
      saveFavoriteWithConfirm(
        editor.log.name,
        editor.log.base,
        undefined,
        () => setFavMessage('Tersimpan ke makanan favorit.'),
        (msg) => setFormError(msg)
      );
      return;
    }
    const name = editor.name.trim();
    const grams = parseNum(editor.grams);
    const kcal = parseNum(editor.kcal);
    const p = parseNum(editor.p);
    const c = parseNum(editor.c);
    const f = parseNum(editor.f);
    const mlRaw = editor.ml.trim();
    const mlVal = mlRaw === '' ? undefined : parseNum(mlRaw);
    if (!name || !(grams > 0) || [kcal, p, c, f].some((n) => !Number.isFinite(n) || n < 0)) {
      setFormError('Lengkapi nama dan angka gizi yang valid sebelum menyimpan favorit.');
      return;
    }
    if (mlVal !== undefined && (!Number.isFinite(mlVal) || mlVal < 0 || mlVal > WATER_MAX_ML)) {
      setFormError(`Volume air harus antara 0 sampai ${fmtKcal(WATER_MAX_ML)} ml.`);
      return;
    }
    saveFavoriteWithConfirm(
      name,
      {
        grams,
        kcal,
        p,
        c,
        f,
        ...(mlVal !== undefined && mlVal > 0 ? { ml: mlVal } : {}),
      },
      undefined,
      () => setFavMessage('Tersimpan ke makanan favorit.'),
      (msg) => setFormError(msg)
    );
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor || saving || (editor.mode === 'create' && editor.createTab === 'ai')) return;
    setFormError(null);

    const gramsVal = parseNum(editor.grams);
    if (!(gramsVal > 0 && Number.isFinite(gramsVal))) {
      setFormError('Gramasi harus lebih dari 0.');
      return;
    }

    setSaving(true);
    try {
      if (editor.mode === 'create' && editor.createTab === 'favorite') {
        if (!selectedFavorite) {
          setFormError('Pilih makanan favorit terlebih dahulu.');
          return;
        }
        await addFromFavorite(selectedFavorite, gramsVal, selectedDate, editor.meal);
        setEditor(null);
        return;
      }

      if (editor.mode === 'edit' && editor.log && editor.editTab === 'portion') {
        const log = editor.log;
        if (editor.meal === log.meal) {
          await changeGrams(log.id, gramsVal);
        } else {
          await updatePortion(log.id, gramsVal, editor.meal);
        }
        setEditor(null);
        return;
      }

      const name = editor.name.trim();
      const groupClean = editor.group.trim();
      const kcalVal = parseNum(editor.kcal);
      const pVal = parseNum(editor.p);
      const cVal = parseNum(editor.c);
      const fVal = parseNum(editor.f);
      const mlRaw = editor.ml.trim();
      const mlVal = mlRaw === '' ? undefined : parseNum(mlRaw);

      if (!name) {
        setFormError('Nama makanan wajib diisi.');
        return;
      }
      if (name.length > 80) {
        setFormError('Nama makanan maksimal 80 karakter.');
        return;
      }
      if (groupClean.length > 80) {
        setFormError('Nama grup maksimal 80 karakter.');
        return;
      }
      if ([kcalVal, pVal, cVal, fVal].some((n) => !Number.isFinite(n) || n < 0)) {
        setFormError('Semua angka gizi harus berupa angka 0 atau lebih.');
        return;
      }
      if (mlVal !== undefined && (!Number.isFinite(mlVal) || mlVal < 0 || mlVal > WATER_MAX_ML)) {
        setFormError(`Volume air harus antara 0 sampai ${fmtKcal(WATER_MAX_ML)} ml.`);
        return;
      }

      const item: Item = {
        name,
        grams: gramsVal,
        kcal: kcalVal,
        p: pVal,
        c: cVal,
        f: fVal,
        ...(mlVal !== undefined && mlVal > 0 ? { ml: mlVal } : {}),
        ...(groupClean ? { group: groupClean } : {}),
      };

      if (editor.mode === 'create') {
        await addManual(item, selectedDate, editor.meal);
      } else if (editor.log) {
        await correctLog(editor.log.id, item, editor.meal);
      }
      setEditor(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (log: FoodLog) => {
    await db.foodLogs.delete(log.id);
    setUndoState({ kind: 'delete', label: log.name, logs: [log] });
    setEditor(null);
  };

  const handleUndo = async () => {
    if (!undoState) return;
    const current = undoState;
    setUndoState(null);
    if (current.kind === 'water') {
      await restoreWater(current.water);
      return;
    }
    await db.foodLogs.bulkPut(current.logs);
  };

  const remainingKcal = activeTarget ? activeTarget.kcal - dayMacros.kcal : null;
  const isOver = remainingKcal !== null && remainingKcal < 0;

  const editorPortionPreview = useMemo(() => {
    if (!editor || editor.mode !== 'edit' || !editor.log) return null;
    const g = parseNum(editor.grams);
    if (!(g > 0 && Number.isFinite(g))) return null;
    return {
      ...nutrition({ ...editor.log, grams: g }),
      ml: waterFromLog({ ...editor.log, grams: g }),
    };
  }, [editor]);

  const favPreview = useMemo(() => {
    if (!selectedFavorite || !editor) return null;
    const g = parseNum(editor.grams);
    if (!(g > 0 && Number.isFinite(g)) || !(selectedFavorite.base.grams > 0)) return null;
    const r = g / selectedFavorite.base.grams;
    const items = selectedFavorite.items?.map((comp) => ({
      name: comp.name,
      grams: comp.base.grams * r,
      kcal: comp.base.kcal * r,
    }));
    return {
      kcal: selectedFavorite.base.kcal * r,
      p: selectedFavorite.base.p * r,
      c: selectedFavorite.base.c * r,
      f: selectedFavorite.base.f * r,
      ml:
        typeof selectedFavorite.base.ml === 'number' && selectedFavorite.base.ml > 0
          ? selectedFavorite.base.ml * r
          : 0,
      items,
    };
  }, [selectedFavorite, editor]);

  const editorWarnings = useMemo(() => {
    if (!editor) return [];
    if (editor.mode === 'create' && editor.createTab === 'favorite') return [];
    if (editor.mode === 'edit' && editor.editTab === 'portion') return [];
    const g = parseNum(editor.grams);
    const kcal = parseNum(editor.kcal);
    const p = parseNum(editor.p);
    const c = parseNum(editor.c);
    const f = parseNum(editor.f);
    if ([g, kcal, p, c, f].some((n) => !Number.isFinite(n) || n < 0) || g <= 0) {
      return [];
    }
    return warnings({
      name: editor.name.trim() || 'Item',
      grams: g,
      kcal,
      p,
      c,
      f,
    });
  }, [editor]);

  const copySummary = useMemo(() => {
    if (!copyPreview) return { count: 0, macros: { kcal: 0, p: 0, c: 0, f: 0 } };
    const picked = copyPreview.items.filter((i) => i.checked).map((i) => nutrition(i.log));
    return { count: picked.length, macros: total(picked) };
  }, [copyPreview]);

  const macroRows = activeTarget
    ? [
        { label: 'Protein', value: dayMacros.p, target: activeTarget.proteinG },
        { label: 'Karbohidrat', value: dayMacros.c, target: activeTarget.carbsG },
        { label: 'Lemak', value: dayMacros.f, target: activeTarget.fatG },
      ]
    : [
        { label: 'Protein', value: dayMacros.p, target: null },
        { label: 'Karbohidrat', value: dayMacros.c, target: null },
        { label: 'Lemak', value: dayMacros.f, target: null },
      ];

  const isLoading = logs === undefined || targets === undefined;

  const calorieProgress = activeTarget && activeTarget.kcal > 0
    ? Math.min(1, Math.max(0, dayMacros.kcal / activeTarget.kcal))
    : dayMacros.kcal > 0
    ? 1
    : 0;
  const ringRadius = 41;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - calorieProgress);

  const macroVisuals: Record<
    string,
    { labelShort: string; textCls: string; barCls: string; Icon: typeof Drumstick }
  > = {
    Protein: {
      labelShort: 'Protein',
      textCls: 'text-sky-700 dark:text-sky-400',
      barCls: 'bg-sky-500',
      Icon: Drumstick,
    },
    Karbohidrat: {
      labelShort: 'Karbo',
      textCls: 'text-amber-700 dark:text-amber-400',
      barCls: 'bg-amber-500',
      Icon: Wheat,
    },
    Lemak: {
      labelShort: 'Lemak',
      textCls: 'text-rose-700 dark:text-rose-400',
      barCls: 'bg-[#F97066]',
      Icon: Droplet,
    },
  };

  const mealIcons: Record<Meal, { Icon: typeof Sunrise; boxCls: string }> = {
    breakfast: {
      Icon: Sunrise,
      boxCls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25',
    },
    lunch: {
      Icon: Sun,
      boxCls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
    },
    dinner: {
      Icon: Moon,
      boxCls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25',
    },
    snack: {
      Icon: Cookie,
      boxCls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25',
    },
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
      {backupReminder.show && (
        <div
          className="md:col-span-12 pk-card p-3.5 flex flex-wrap items-center justify-between gap-2.5 border-amber-500/35"
          role="region"
          aria-label="Pengingat backup"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold pk-text">
                Waktunya backup data
              </div>
              <p className="text-xs pk-text-muted mt-0.5">
                {backupReminder.neverBackedUp
                  ? `Kamu belum pernah backup dan catatan tertua sudah ${backupReminder.daysSince ?? 14} hari.`
                  : `Backup terakhir sudah ${backupReminder.daysSince ?? 14} hari yang lalu.`}{' '}
                Semua data hanya tersimpan di perangkat ini.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSnoozeBackup}
              className="min-h-[44px] px-3 pk-btn-ghost text-xs font-bold whitespace-nowrap"
            >
              Ingatkan besok
            </button>
            <button
              type="button"
              onClick={() => void handleQuickBackup()}
              className="min-h-[44px] px-4 pk-btn-primary text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shadow-[0_0_20px_rgba(16,185,129,0.25)]"
            >
              <Download className="w-4 h-4" />
              Backup sekarang
            </button>
          </div>
        </div>
      )}

      {/* Date Navigator */}
      <section className="md:col-span-12" aria-label="Pemilih tanggal">
        <div className="pk-card rounded-2xl px-2 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onDateChange(shiftDate(selectedDate, -1))}
            aria-label="Hari sebelumnya"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl pk-btn-ghost shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex items-center justify-center gap-1.5 min-w-0 flex-1 flex-wrap">
            <Calendar className="w-4 h-4 pk-accent-text shrink-0 hidden sm:block" aria-hidden="true" />
            <label htmlFor="today-date-input" className="sr-only">
              Pilih tanggal
            </label>
            <input
              id="today-date-input"
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && onDateChange(e.target.value)}
              className="min-h-[44px] max-w-[160px] text-center bg-transparent text-sm font-bold tabular-nums pk-text rounded-lg px-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {selectedDate !== today && (
              <button
                type="button"
                onClick={() => onDateChange(today)}
                className="min-h-[44px] px-3 rounded-full pk-badge-emerald text-xs font-bold whitespace-nowrap shrink-0"
              >
                Ke Hari Ini
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => onDateChange(shiftDate(selectedDate, 1))}
            aria-label="Hari berikutnya"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl pk-btn-ghost shrink-0"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </section>

      {/* Kartu Informasi Gizi */}
      <section className="md:col-span-12">
        <div className="pk-card p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold tracking-tight pk-text leading-tight truncate">
                Informasi Gizi
              </h1>
              <p className="text-xs pk-text-muted mt-0.5 truncate">
                {fmtDateFull(selectedDate)}
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToSettings}
              className="min-h-[44px] -my-1 px-3 rounded-full pk-badge-emerald text-xs font-bold whitespace-nowrap shrink-0 hover:brightness-105 transition-all"
            >
              Atur target
            </button>
          </div>

          {/* Bagian utama ramping: Donut ring + Total Dikonsumsi */}
          <div className="grid grid-cols-[auto_1fr] gap-3.5 items-center">
            <div className="relative w-24 h-24 shrink-0">
              <svg
                viewBox="0 0 100 100"
                className="w-full h-full -rotate-90"
                role="img"
                aria-label="Progres kalori harian"
              >
                <defs>
                  <linearGradient id="pk-emerald-ring" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={isOver ? '#F97066' : '#10B981'} />
                    <stop offset="100%" stopColor={isOver ? '#EF4444' : '#34D399'} />
                  </linearGradient>
                </defs>
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--pk-ring-track)"
                  strokeWidth="9"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#pk-emerald-ring)"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                  className="transition-[stroke-dashoffset] duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-1.5">
                <span
                  className={`text-lg font-extrabold tabular-nums leading-none ${
                    isOver ? 'pk-danger-text' : 'pk-text'
                  }`}
                >
                  {activeTarget
                    ? fmtKcal(Math.abs(remainingKcal ?? 0))
                    : fmtKcal(dayMacros.kcal)}
                </span>
                <span className="text-[10px] font-semibold pk-text-muted mt-0.5 leading-tight">
                  {activeTarget
                    ? isOver
                      ? 'Lebih kkal'
                      : 'Sisa kkal'
                    : 'Tercatat'}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold pk-text-muted min-w-0">
                  <Flame className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">Total Dikonsumsi</span>
                </div>
                {isOver && (
                  <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold pk-danger-box whitespace-nowrap shrink-0">
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    Melebihi
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums leading-none pk-text">
                  {fmtKcal(dayMacros.kcal)}
                </span>
                <span className="text-xs sm:text-sm font-bold pk-text-muted">kkal</span>
              </div>
              {activeTarget ? (
                <div className="text-xs pk-text-muted tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>Target: {fmtKcal(activeTarget.kcal)} kkal</span>
                  <span className="font-semibold pk-accent-text">
                    {activeTarget.kcal > 0
                      ? `${Math.round((dayMacros.kcal / activeTarget.kcal) * 100)}% tercapai`
                      : '0% tercapai'}
                  </span>
                </div>
              ) : (
                <p className="text-xs pk-text-muted">
                  Target harian belum diatur.
                </p>
              )}
            </div>
          </div>

          {/* Baris makro 3 kolom sejajar */}
          <div className="grid grid-cols-3 gap-2.5 pt-2.5 border-t pk-divider">
            {macroRows.map((m) => {
              const vis = macroVisuals[m.label] ?? macroVisuals.Protein;
              const MacroIcon = vis.Icon;
              const ratio = m.target && m.target > 0 ? m.value / m.target : 0;
              const pct = m.target && m.target > 0 ? Math.round(ratio * 100) : null;
              return (
                <div key={m.label} className="flex flex-col gap-1 min-w-0">
                  <div className="flex items-center justify-between gap-1 text-xs tabular-nums min-w-0">
                    <span className={`inline-flex items-center gap-1 font-bold truncate ${vis.textCls}`}>
                      <MacroIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{vis.labelShort}</span>
                    </span>
                    <span className="font-bold pk-text shrink-0">
                      {fmtGram(m.value)}g
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full pk-track overflow-hidden">
                    <div
                      className={`h-full rounded-full origin-left transition-transform duration-300 ${vis.barCls}`}
                      style={{
                        width: '100%',
                        transform: `scaleX(${m.target !== null ? Math.min(1, ratio) : m.value > 0 ? 1 : 0})`,
                      }}
                    />
                  </div>
                  {m.target !== null && (
                    <div className="text-[11px] pk-text-muted tabular-nums truncate">
                      / {fmtGram(m.target)}g · {pct}%
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Baris 3 tombol sejajar */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => openCreate('breakfast', 'manual')}
              className="min-h-[52px] sm:min-h-[44px] px-1.5 py-1.5 pk-btn-primary shadow-[0_0_20px_rgba(16,185,129,0.25)] font-bold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-all"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Tambah Manual</span>
            </button>
            <button
              type="button"
              onClick={openImportPanel}
              className="min-h-[52px] sm:min-h-[44px] px-1.5 py-1.5 pk-btn-ai font-bold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-all"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Import AI</span>
            </button>
            <button
              type="button"
              onClick={() => openCreate('breakfast', 'favorite')}
              className="min-h-[52px] sm:min-h-[44px] px-1.5 py-1.5 pk-btn-ghost font-bold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-all"
            >
              <Star className="w-4 h-4 shrink-0 text-amber-500 dark:text-amber-300" />
              <span>Favorit ({favorites?.length ?? 0})</span>
            </button>
          </div>
        </div>
      </section>

      {/* Kartu Hidrasi Harian */}
      <HydrationCard
        selectedDate={selectedDate}
        logs={logs ?? []}
        onWaterDeleted={(entry) =>
          setUndoState({
            kind: 'water',
            label: `Air ${fmtKcal(entry.ml)} ml`,
            water: entry,
          })
        }
      />

      {/* Timer Puasa Intermiten */}
      <FastingCard />

      {/* Jurnal Makan */}
      <section className="md:col-span-12 flex flex-col gap-2.5 pt-0.5">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h2 className="text-lg font-extrabold tracking-tight pk-text">
            Jurnal Makan
          </h2>
          <span className="text-xs sm:text-sm font-bold pk-text-muted tabular-nums">
            {fmtKcal(dayMacros.kcal)} kkal total
          </span>
        </div>

        {isLoading ? (
          <div className="pk-card p-3.5 text-sm pk-text-muted">
            Memuat catatan harian...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
            {MEAL_ORDER.map((meal) => {
              const mealLogs = grouped[meal];
              const mealEntries = buildMealEntries(mealLogs);
              const yMealLogs = yesterdayGrouped[meal];
              const sub = total(mealLogs.map((l) => nutrition(l)));
              const hasActions = yMealLogs.length > 0 || mealLogs.length >= 1;
              const { Icon: MealIcon, boxCls } = mealIcons[meal];
              return (
                <div
                  key={meal}
                  className="pk-card overflow-hidden flex flex-col"
                >
                  <div className="p-3.5 flex flex-col gap-2 border-b pk-divider">
                    <div className="flex items-center gap-3">
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${boxCls}`}>
                        <MealIcon className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-extrabold pk-text leading-tight truncate">
                          {MEAL_LABELS[meal]}
                        </h3>
                        <p className="text-xs pk-text-muted tabular-nums mt-0.5 truncate">
                          {mealLogs.length} item • {fmtKcal(sub.kcal)} kkal
                        </p>
                        {mealLogs.length > 0 && (
                          <p className="text-[11px] pk-text-muted tabular-nums mt-0.5 truncate">
                            P {fmtGram(sub.p)}g · K {fmtGram(sub.c)}g · L {fmtGram(sub.f)}g
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => openCreate(meal, 'manual')}
                        aria-label={`Tambah makanan ke ${MEAL_LABELS[meal]}`}
                        className="min-h-[44px] min-w-[44px] rounded-full pk-btn-ghost flex items-center justify-center shrink-0"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>

                    {hasActions && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t pk-divider">
                        {mealLogs.length >= 1 && (
                          <button
                            type="button"
                            onClick={() => openMoveModal(MEAL_LABELS[meal], mealLogs, meal, false)}
                            className="min-h-[44px] px-2.5 rounded-xl pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            Pindahkan
                          </button>
                        )}
                        {mealLogs.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => openMergeModal(meal)}
                            className="min-h-[44px] px-2.5 rounded-xl pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            Gabungkan
                          </button>
                        )}
                        {yMealLogs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openCopyFromYesterday(meal)}
                            className="min-h-[44px] px-2.5 rounded-xl pk-accent-text hover:bg-emerald-500/10 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Salin dari kemarin ({yMealLogs.length})
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {mealEntries.length === 0 ? (
                    <p className="px-4 py-4 text-sm pk-text-muted">
                      Belum ada catatan.
                    </p>
                  ) : (
                    <ul className="divide-y pk-divider">
                      {mealEntries.map((entry) => {
                        if (entry.kind === 'single') {
                          const log = entry.log;
                          const n = nutrition(log);
                          const mlVal = waterFromLog(log);
                          return (
                            <li key={log.id}>
                              <button
                                type="button"
                                onClick={() => openEdit(log)}
                                className="w-full min-h-[60px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold text-sm pk-text truncate">
                                    {formatFoodTitleWithPortion(log.name, log.grams, log.base.grams)}
                                  </div>
                                  <div className="text-xs pk-text-muted tabular-nums mt-0.5">
                                    {fmtGram(log.grams)} g · P {fmtGram(n.p)} g · K {fmtGram(n.c)} g · L {fmtGram(n.f)} g
                                    {mlVal > 0 ? ` · ${fmtKcal(mlVal)} ml` : ''}
                                    {log.source === 'ai-import' ? ' · Import AI' : ' · Manual'}
                                  </div>
                                </div>
                                <div className="text-right shrink-0 tabular-nums">
                                  <div className="text-base font-extrabold pk-text">
                                    {fmtKcal(n.kcal)}
                                  </div>
                                  <div className="text-[11px] pk-text-muted">
                                    kkal
                                  </div>
                                </div>
                              </button>
                            </li>
                          );
                        }

                        const isExpanded = !!expandedGroups[entry.groupId];
                        return (
                          <li key={`group-${entry.groupId}`}>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedGroups((prev) => ({
                                  ...prev,
                                  [entry.groupId]: !prev[entry.groupId],
                                }))
                              }
                              aria-expanded={isExpanded}
                              className="w-full min-h-[64px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <ChevronDown
                                  className={`w-5 h-5 shrink-0 mt-0.5 pk-text-secondary transition-transform ${
                                    isExpanded ? 'rotate-180' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="font-extrabold text-sm pk-text truncate">
                                    {entry.groupName}
                                  </div>
                                  <div className="text-xs pk-text-muted tabular-nums mt-0.5">
                                    {entry.logs.length} komponen · {fmtGram(entry.totalGrams)} g · P {fmtGram(entry.macros.p)} g · K {fmtGram(entry.macros.c)} g · L {fmtGram(entry.macros.f)} g
                                  </div>
                                </div>
                              </div>
                              <div className="text-right shrink-0 tabular-nums">
                                <div className="text-base font-extrabold pk-accent-text">
                                  {fmtKcal(entry.macros.kcal)}
                                </div>
                                <div className="text-[11px] pk-text-muted">
                                  kkal
                                </div>
                              </div>
                            </button>

                            {isExpanded && (
                              <div className="border-t pk-divider bg-black/[0.03] dark:bg-black/25">
                                <div className="px-4 py-1.5 flex flex-wrap items-center justify-end gap-1.5 border-b pk-divider">
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveGroupAsFavorite(entry)}
                                    className="min-h-[44px] px-2.5 rounded-xl text-xs font-bold pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Star className="w-4 h-4 text-amber-500 dark:text-amber-300" />
                                    Simpan favorit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openMoveModal(entry.groupName, entry.logs, meal, false)}
                                    className="min-h-[44px] px-2.5 rounded-xl text-xs font-bold pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <ArrowRightLeft className="w-4 h-4" />
                                    Pindahkan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openGroupModal(entry)}
                                    className="min-h-[44px] px-2.5 rounded-xl text-xs font-bold pk-accent-text hover:bg-emerald-500/10 flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <SlidersHorizontal className="w-4 h-4" />
                                    Ubah porsi grup
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteGroup(entry)}
                                    className="min-h-[44px] px-2.5 rounded-xl text-xs font-bold pk-danger-text hover:bg-red-500/10 flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    Hapus grup
                                  </button>
                                </div>

                                <ul className="divide-y pk-divider">
                                  {entry.logs.map((log) => {
                                    const n = nutrition(log);
                                    const mlVal = waterFromLog(log);
                                    return (
                                      <li key={log.id}>
                                        <button
                                          type="button"
                                          onClick={() => openEdit(log)}
                                          className="w-full min-h-[54px] pl-11 pr-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                                        >
                                          <div className="min-w-0 flex-1">
                                            <div className="font-bold text-sm pk-text truncate">
                                              {formatFoodTitleWithPortion(log.name, log.grams, log.base.grams)}
                                            </div>
                                            <div className="text-xs pk-text-muted tabular-nums mt-0.5">
                                              {fmtGram(log.grams)} g · P {fmtGram(n.p)} g · K {fmtGram(n.c)} g · L {fmtGram(n.f)} g
                                              {mlVal > 0 ? ` · ${fmtKcal(mlVal)} ml` : ''}
                                            </div>
                                          </div>
                                          <div className="text-right shrink-0 tabular-nums text-sm font-bold pk-text">
                                            {fmtKcal(n.kcal)} kkal
                                          </div>
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Banner Urungkan Hapus / Pindah */}
      {undoState && (
        <div
          className="fixed bottom-20 left-4 right-4 md:left-auto md:right-6 md:max-w-sm z-40 pk-modal rounded-2xl px-4 py-2 flex items-center justify-between gap-3"
          role="status"
        >
          <span className="text-sm font-semibold pk-text truncate">
            {undoState.kind === 'move' ? 'Dipindahkan' : 'Dihapus'}: {undoState.label}
            {undoState.kind !== 'water' && undoState.logs.length > 1
              ? ` (${undoState.logs.length} item)`
              : ''}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              className="min-h-[44px] px-3 rounded-xl text-sm font-bold pk-accent-text hover:bg-emerald-500/10 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Undo2 className="w-4 h-4" />
              Urungkan
            </button>
            <button
              type="button"
              onClick={() => setUndoState(null)}
              aria-label="Tutup pemberitahuan"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-text-muted hover:bg-black/5 dark:hover:bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Modal Pindahkan Catatan */}
      {moveModal && (
        <div
          className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-modal-title"
          onClick={() => setMoveModal(null)}
        >
          <form
            onSubmit={handleConfirmMove}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b pk-divider pb-3">
              <div className="min-w-0">
                <h2
                  id="move-modal-title"
                  className="text-lg font-extrabold tracking-tight pk-text truncate"
                >
                  Pindahkan Catatan
                </h2>
                <p className="text-xs pk-text-muted truncate mt-0.5">
                  {moveModal.label}
                  {moveModal.logs.length > 1 ? ` (${moveModal.logs.length} item)` : ''} · dari{' '}
                  {fmtDateShort(moveModal.sourceDate)} ({MEAL_LABELS[moveModal.sourceMeal]})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoveModal(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {moveModal.detachGroup && (
              <div className="pk-surface-alt rounded-xl p-3 text-xs font-medium pk-text-secondary">
                Karena hanya satu komponen grup yang dipindahkan, item ini akan dilepaskan dari grupnya.
              </div>
            )}

            <div>
              <label
                htmlFor="move-target-date"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Tanggal tujuan
              </label>
              <input
                id="move-target-date"
                type="date"
                value={moveModal.targetDate}
                onChange={(e) =>
                  setMoveModal({ ...moveModal, targetDate: e.target.value, error: null })
                }
                className="w-full min-h-[48px] rounded-xl pk-input px-3 text-sm font-bold tabular-nums focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="move-target-meal"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Waktu makan tujuan
              </label>
              <select
                id="move-target-meal"
                value={moveModal.targetMeal}
                onChange={(e) =>
                  setMoveModal({ ...moveModal, targetMeal: e.target.value as Meal, error: null })
                }
                className="w-full min-h-[48px] rounded-xl pk-input px-3 text-sm focus:outline-none"
              >
                {MEAL_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {MEAL_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            {moveModal.error && (
              <p className="text-sm font-bold pk-danger-text" role="alert">
                {moveModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t pk-divider">
              <button
                type="button"
                onClick={() => setMoveModal(null)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-xl pk-btn-primary disabled:opacity-50 text-sm font-bold"
              >
                {saving ? 'Memindahkan...' : 'Pindahkan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pemberitahuan Status */}
      {statusNotice && !undoState && (
        <div
          className="fixed bottom-20 left-4 right-4 md:left-auto md:right-6 md:max-w-sm z-40 pk-modal rounded-2xl px-4 py-2 flex items-center justify-between gap-3"
          role="status"
        >
          <span className="text-sm font-semibold pk-text flex items-center gap-2 min-w-0">
            <Check className="w-4 h-4 pk-accent-text shrink-0" />
            <span className="leading-snug">{statusNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Tutup pemberitahuan"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-text-muted hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Modal Ubah Porsi Grup */}
      {groupModal && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="group-scale-title"
          onClick={() => setGroupModal(null)}
        >
          <form
            onSubmit={handleSaveGroupScale}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe max-h-[92dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b pk-divider pb-3">
              <div className="min-w-0">
                <h2
                  id="group-scale-title"
                  className="text-lg font-extrabold tracking-tight pk-text truncate"
                >
                  Ubah Porsi Grup
                </h2>
                <p className="text-xs pk-text-muted tabular-nums mt-0.5">
                  {groupModal.logs.length} komponen · saat ini {fmtGram(groupModal.currentTotalGrams)} g
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGroupModal(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label
                htmlFor="group-rename-input"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Nama hidangan / grup
              </label>
              <input
                id="group-rename-input"
                type="text"
                maxLength={80}
                value={groupModal.rename}
                onChange={(e) => setGroupModal({ ...groupModal, rename: e.target.value })}
                className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm font-bold focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="group-total-grams"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Total berat baru (gram)
              </label>
              <input
                id="group-total-grams"
                type="text"
                inputMode="decimal"
                value={groupModal.targetTotalGrams}
                onChange={(e) =>
                  setGroupModal({
                    ...groupModal,
                    resetToBase: false,
                    targetTotalGrams: e.target.value,
                    error: null,
                  })
                }
                className="w-full min-h-[48px] rounded-xl pk-input px-3 text-lg font-bold tabular-nums focus:outline-none"
              />

              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {[0.5, 0.75, 1, 1.5, 2].map((mult) => (
                  <button
                    key={mult}
                    type="button"
                    onClick={() =>
                      setGroupModal({
                        ...groupModal,
                        resetToBase: false,
                        targetTotalGrams: fmtNumInput(groupModal.currentTotalGrams * mult),
                        error: null,
                      })
                    }
                    className="min-h-[44px] rounded-xl pk-btn-ghost text-xs font-bold tabular-nums"
                  >
                    {String(mult).replace('.', ',')}×
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  const baseSum = groupModal.logs.reduce((s, l) => s + l.base.grams, 0);
                  setGroupModal({
                    ...groupModal,
                    resetToBase: true,
                    targetTotalGrams: fmtNumInput(baseSum),
                    error: null,
                  });
                }}
                className="mt-2 min-h-[44px] px-3 rounded-xl pk-btn-ghost text-xs font-bold"
              >
                Kembalikan ke porsi acuan awal
              </button>
            </div>

            {groupModalPreview?.valid && (
              <div className="pk-surface-alt rounded-xl p-3 flex flex-col gap-2">
                <div className="flex items-baseline justify-between border-b pk-divider pb-2 tabular-nums">
                  <span className="text-xs font-semibold pk-text-secondary">
                    Pratinjau ({fmtGram(groupModalPreview.totalGrams)} g
                    {groupModal.resetToBase
                      ? ' · acuan awal'
                      : groupModalPreview.factor
                      ? ` · ${String(Math.round(groupModalPreview.factor * 100) / 100).replace('.', ',')}×`
                      : ''}
                    )
                  </span>
                  <span className="text-lg font-extrabold pk-accent-text">
                    {fmtKcal(groupModalPreview.macros.kcal)} kkal
                  </span>
                </div>
                <div className="text-xs pk-text-secondary tabular-nums">
                  Protein {fmtGram(groupModalPreview.macros.p)} g · Karbo{' '}
                  {fmtGram(groupModalPreview.macros.c)} g · Lemak{' '}
                  {fmtGram(groupModalPreview.macros.f)} g
                </div>
                <ul className="divide-y pk-divider text-xs tabular-nums pt-1">
                  {groupModalPreview.items.map(({ log, nextGrams, macros }) => (
                    <li key={log.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="pk-text-secondary truncate">
                        {log.name}
                      </span>
                      <span className="font-bold pk-text whitespace-nowrap shrink-0">
                        {fmtGram(nextGrams)} g · {fmtKcal(macros.kcal)} kkal
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {groupModal.error && (
              <p className="text-sm font-bold pk-danger-text" role="alert">
                {groupModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t pk-divider">
              <button
                type="button"
                onClick={() => setGroupModal(null)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || !groupModalPreview?.valid}
                className="min-h-[44px] px-5 rounded-xl pk-btn-primary disabled:opacity-50 text-sm font-bold"
              >
                {saving ? 'Menyimpan...' : 'Terapkan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Gabungkan Item Lama */}
      {mergeModal && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="merge-modal-title"
          onClick={() => setMergeModal(null)}
        >
          <form
            onSubmit={handleConfirmMerge}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe max-h-[90dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b pk-divider pb-3">
              <div className="min-w-0">
                <h2
                  id="merge-modal-title"
                  className="text-lg font-extrabold tracking-tight pk-text truncate"
                >
                  Gabungkan {MEAL_LABELS[mergeModal.meal]}
                </h2>
                <p className="text-xs pk-text-muted mt-0.5">
                  Pilih minimal 2 item untuk dijadikan satu grup hidangan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMergeModal(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label
                htmlFor="merge-group-name"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Nama hidangan / grup
              </label>
              <input
                id="merge-group-name"
                type="text"
                maxLength={80}
                value={mergeModal.groupName}
                onChange={(e) =>
                  setMergeModal({ ...mergeModal, groupName: e.target.value, error: null })
                }
                placeholder="Contoh: Siomay Bandung"
                className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm font-bold focus:outline-none"
              />
            </div>

            <ul className="divide-y pk-divider border-t border-b pk-divider">
              {grouped[mergeModal.meal].map((log) => {
                const checked = mergeModal.selectedIds.includes(log.id);
                const n = nutrition(log);
                return (
                  <li key={log.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setMergeModal((prev) => {
                          if (!prev) return null;
                          const next = checked
                            ? prev.selectedIds.filter((id) => id !== log.id)
                            : [...prev.selectedIds, log.id];
                          return { ...prev, selectedIds: next, error: null };
                        })
                      }
                      aria-pressed={checked}
                      className="w-full min-h-[56px] py-2.5 px-1 flex items-center gap-3 text-left hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors"
                    >
                      {checked ? (
                        <CheckSquare className="w-6 h-6 pk-accent-text shrink-0" />
                      ) : (
                        <Square className="w-6 h-6 pk-text-muted shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold pk-text truncate">
                          {log.name}
                        </div>
                        <div className="text-xs pk-text-muted tabular-nums">
                          {fmtGram(log.grams)} g · {fmtKcal(n.kcal)} kkal
                          {log.group ? ` · Grup: ${log.group}` : ''}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {mergeModal.error && (
              <p className="text-sm font-bold pk-danger-text" role="alert">
                {mergeModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t pk-divider">
              <button
                type="button"
                onClick={() => setMergeModal(null)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || mergeModal.selectedIds.length < 2}
                className="min-h-[44px] px-5 rounded-xl pk-btn-primary disabled:opacity-50 text-sm font-bold"
              >
                {saving
                  ? 'Menggabungkan...'
                  : `Gabungkan ${mergeModal.selectedIds.length} item`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Salin dari Kemarin */}
      {copyPreview && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="copy-preview-title"
          onClick={() => setCopyPreview(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe max-h-[90dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b pk-divider pb-3">
              <div className="min-w-0">
                <h2
                  id="copy-preview-title"
                  className="text-lg font-extrabold tracking-tight pk-text truncate"
                >
                  Salin {MEAL_LABELS[copyPreview.meal]}
                </h2>
                <p className="text-xs pk-text-muted mt-0.5">
                  Dari {fmtDateShort(yesterday)} ke {fmtDateShort(selectedDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCopyPreview(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {grouped[copyPreview.meal].length > 0 && (
              <div
                className="pk-surface-alt rounded-xl border border-amber-500/35 p-3 flex items-start gap-2 text-xs font-semibold pk-text"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <span>
                  {MEAL_LABELS[copyPreview.meal]} pada {fmtDateShort(selectedDate)} sudah berisi{' '}
                  {grouped[copyPreview.meal].length} item. Item terpilih akan ditambahkan sebagai catatan manual baru.
                </span>
              </div>
            )}

            <ul className="divide-y pk-divider border-t border-b pk-divider">
              {copyPreview.items.map((entry, idx) => {
                const n = nutrition(entry.log);
                return (
                  <li key={entry.log.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setCopyPreview((prev) =>
                          prev
                            ? {
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx ? { ...it, checked: !it.checked } : it
                                ),
                              }
                            : null
                        )
                      }
                      aria-pressed={entry.checked}
                      className={`w-full min-h-[56px] py-2.5 px-1 flex items-center gap-3 text-left rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${
                        entry.checked ? '' : 'opacity-50'
                      }`}
                    >
                      {entry.checked ? (
                        <CheckSquare className="w-6 h-6 pk-accent-text shrink-0" />
                      ) : (
                        <Square className="w-6 h-6 pk-text-muted shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold pk-text truncate">
                          {entry.log.name}
                        </div>
                        <div className="text-xs pk-text-muted tabular-nums">
                          {fmtGram(entry.log.grams)} g · P {fmtGram(n.p)} g · K {fmtGram(n.c)} g · L {fmtGram(n.f)} g
                          {entry.log.group ? ` · Grup: ${entry.log.group}` : ''}
                        </div>
                      </div>
                      <span className="text-sm font-extrabold tabular-nums pk-text shrink-0">
                        {fmtKcal(n.kcal)} kkal
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between text-sm tabular-nums">
              <span className="pk-text-muted">
                {copySummary.count} item dipilih
              </span>
              <span className="font-extrabold pk-text">
                {fmtKcal(copySummary.macros.kcal)} kkal
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t pk-divider">
              <button
                type="button"
                onClick={() => setCopyPreview(null)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving || copySummary.count === 0}
                onClick={handleConfirmCopy}
                className="min-h-[44px] px-5 rounded-xl pk-btn-primary disabled:opacity-50 text-sm font-bold"
              >
                {saving ? 'Menyalin...' : `Salin ${copySummary.count} item`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Ubah Item */}
      {editor && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="food-editor-title"
          onClick={() => setEditor(null)}
        >
          <form
            onSubmit={handleSaveEditor}
            onClick={(e) => e.stopPropagation()}
            className={`w-full pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe max-h-[92dvh] overflow-y-auto flex flex-col gap-4 ${
              editor.mode === 'create' && editor.createTab === 'ai'
                ? 'md:max-w-2xl'
                : 'md:max-w-lg'
            }`}
          >
            <div className="flex items-center justify-between gap-3 border-b pk-divider pb-3">
              <h2
                id="food-editor-title"
                className="text-lg font-extrabold tracking-tight pk-text truncate"
              >
                {editor.mode === 'create' ? 'Tambah Makanan' : editor.log?.name}
              </h2>
              <button
                type="button"
                onClick={() => setEditor(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editor.mode === 'create' && (
              <div
                className="grid grid-cols-3 gap-1 pk-surface-alt p-1 rounded-xl"
                role="tablist"
                aria-label="Metode tambah makanan"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={editor.createTab === 'manual'}
                  onClick={() => {
                    setFormError(null);
                    setEditor({ ...editor, createTab: 'manual' });
                  }}
                  className={`min-h-[44px] px-1 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                    editor.createTab === 'manual'
                      ? 'pk-btn-primary'
                      : 'pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  Manual
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editor.createTab === 'favorite'}
                  onClick={() => {
                    setFormError(null);
                    setEditor({ ...editor, createTab: 'favorite' });
                  }}
                  className={`min-h-[44px] px-1 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                    editor.createTab === 'favorite'
                      ? 'pk-btn-primary'
                      : 'pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  Favorit ({favorites?.length ?? 0})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editor.createTab === 'ai'}
                  onClick={() => {
                    setFormError(null);
                    setAiTabVisited(true);
                    setEditor({ ...editor, createTab: 'ai' });
                  }}
                  className={`min-h-[44px] px-1 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                    editor.createTab === 'ai'
                      ? 'pk-btn-primary'
                      : 'pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  AI
                </button>
              </div>
            )}

            {editor.mode === 'edit' && (
              <div className="grid grid-cols-2 gap-1.5 pk-surface-alt p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setEditor({ ...editor, editTab: 'portion' })}
                  className={`min-h-[44px] rounded-lg text-sm font-bold transition-colors ${
                    editor.editTab === 'portion'
                      ? 'pk-btn-primary'
                      : 'pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  Ubah Porsi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!editor.log) return;
                    const cur = nutrition(editor.log);
                    setEditor({
                      ...editor,
                      editTab: 'correct',
                      name: editor.log.name,
                      group: editor.log.group ?? '',
                      grams: editor.grams,
                      kcal: fmtNumInput(
                        editorPortionPreview ? editorPortionPreview.kcal : cur.kcal
                      ),
                      p: fmtNumInput(
                        editorPortionPreview ? editorPortionPreview.p : cur.p
                      ),
                      c: fmtNumInput(
                        editorPortionPreview ? editorPortionPreview.c : cur.c
                      ),
                      f: fmtNumInput(
                        editorPortionPreview ? editorPortionPreview.f : cur.f
                      ),
                      ml: (() => {
                        const mlPreview = editorPortionPreview
                          ? editorPortionPreview.ml
                          : waterFromLog(editor.log);
                        return mlPreview > 0 ? fmtNumInput(mlPreview) : '';
                      })(),
                    });
                  }}
                  className={`min-h-[44px] rounded-lg text-sm font-bold transition-colors ${
                    editor.editTab === 'correct'
                      ? 'pk-btn-primary'
                      : 'pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  Koreksi Gizi
                </button>
              </div>
            )}

            {editor.mode === 'create' && aiTabVisited && (
              <div className={editor.createTab === 'ai' ? '' : 'hidden'}>
                <ImportView
                  embedded
                  defaultDate={selectedDate}
                  defaultMeal={editor.meal}
                  preferDefaults
                  onMealChange={(nextMeal) =>
                    setEditor((prev) => (prev ? { ...prev, meal: nextMeal } : prev))
                  }
                  sharedImport={null}
                  onManualCopy={onManualCopy}
                  onSavedNavigate={(savedDate, savedMeal, savedCount) => {
                    onDateChange(savedDate);
                    setEditor(null);
                    const mealLabel = savedMeal ? MEAL_LABELS[savedMeal] : '';
                    const countLabel = savedCount ? `${savedCount} item ` : '';
                    setStatusNotice(
                      `${countLabel}disimpan ke ${mealLabel ? `${mealLabel} · ` : ''}${fmtDateShort(savedDate)} (${savedDate}).`
                    );
                  }}
                />
              </div>
            )}

            {!(editor.mode === 'create' && editor.createTab === 'ai') && (
              <div>
                <label
                  htmlFor="editor-meal"
                  className="block text-xs font-semibold pk-text-secondary mb-1"
                >
                  Waktu makan
                </label>
                <select
                  id="editor-meal"
                  value={editor.meal}
                  onChange={(e) => setEditor({ ...editor, meal: e.target.value as Meal })}
                  className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm focus:outline-none"
                >
                  {MEAL_ORDER.map((m) => (
                    <option key={m} value={m}>
                      {MEAL_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {editor.mode === 'create' && editor.createTab === 'ai' ? null : editor.mode === 'create' && editor.createTab === 'favorite' ? (
              <>
                <div className="relative">
                  <label htmlFor="fav-search" className="sr-only">
                    Cari makanan favorit
                  </label>
                  <Search className="w-4 h-4 pk-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="fav-search"
                    type="search"
                    value={favSearch}
                    onChange={(e) => setFavSearch(e.target.value)}
                    placeholder="Cari makanan favorit..."
                    className="w-full min-h-[44px] rounded-xl pk-input pl-9 pr-3 text-sm focus:outline-none"
                  />
                </div>

                {(favorites?.length ?? 0) === 0 ? (
                  <p className="text-sm pk-text-muted border border-dashed pk-divider rounded-xl p-4 text-center">
                    Belum ada makanan favorit. Ketuk item di Hari Ini lalu pilih “Simpan favorit”.
                  </p>
                ) : filteredFavorites.length === 0 ? (
                  <p className="text-sm pk-text-muted p-3 text-center">
                    Tidak ada favorit yang cocok dengan “{favSearch}”.
                  </p>
                ) : (
                  <ul className="max-h-52 overflow-y-auto divide-y pk-divider border pk-divider rounded-xl">
                    {filteredFavorites.map((fav) => {
                      const active = selectedFavId === fav.id;
                      return (
                        <li key={fav.id} className="flex items-stretch">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedFavId(fav.id);
                              setEditor({ ...editor, grams: fmtNumInput(fav.base.grams) });
                            }}
                            className={`flex-1 min-h-[52px] px-3 py-2 text-left flex flex-col justify-center transition-colors ${
                              active
                                ? 'bg-emerald-500/15'
                                : 'hover:bg-black/5 dark:hover:bg-white/5'
                            }`}
                          >
                            <span className="text-sm font-bold pk-text truncate">
                              {fav.name}
                            </span>
                            <span className="text-xs pk-text-muted tabular-nums">
                              {fav.items?.length ? `${fav.items.length} komponen · ` : ''}
                              {fmtGram(fav.base.grams)} g · {fmtKcal(fav.base.kcal)} kkal · P{fmtGram(fav.base.p)} K{fmtGram(fav.base.c)} L{fmtGram(fav.base.f)}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus favorit ${fav.name}`}
                            onClick={() => {
                              setConfirmDialog({
                                title: 'Hapus favorit?',
                                message: `Hapus "${fav.name}" dari daftar makanan favorit? Catatan harian yang sudah tersimpan tidak ikut terhapus.`,
                                confirmLabel: 'Hapus favorit',
                                danger: true,
                                onConfirm: async () => {
                                  await deleteFavorite(fav.id);
                                  if (selectedFavId === fav.id) setSelectedFavId(null);
                                  setStatusNotice(`Favorit "${fav.name}" dihapus.`);
                                },
                              });
                            }}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center border-l pk-divider pk-text-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {selectedFavorite && (
                  <>
                    <div>
                      <label
                        htmlFor="fav-grams"
                        className="block text-xs font-semibold pk-text-secondary mb-1"
                      >
                        {selectedFavorite.items?.length ? 'Total gramasi (g)' : 'Gramasi (g)'}
                      </label>
                      <input
                        id="fav-grams"
                        type="text"
                        inputMode="decimal"
                        value={editor.grams}
                        onChange={(e) => setEditor({ ...editor, grams: e.target.value })}
                        className="w-full min-h-[48px] rounded-xl pk-input px-3 text-lg font-bold tabular-nums focus:outline-none"
                      />
                      {selectedFavorite.items?.length ? (
                        <div className="mt-2 grid grid-cols-4 gap-1.5">
                          {[0.5, 1, 1.5, 2].map((mult) => (
                            <button
                              key={mult}
                              type="button"
                              onClick={() =>
                                setEditor({
                                  ...editor,
                                  grams: fmtNumInput(selectedFavorite.base.grams * mult),
                                })
                              }
                              className="min-h-[44px] rounded-xl pk-btn-ghost text-xs font-bold tabular-nums"
                            >
                              {String(mult).replace('.', ',')}×
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    {favPreview && (
                      <div className="pk-surface-alt rounded-xl p-3 tabular-nums">
                        <div className="flex items-baseline justify-between border-b pk-divider pb-1.5 mb-2">
                          <span className="text-xs font-semibold pk-text-secondary">
                            {selectedFavorite.name}
                          </span>
                          <span className="text-lg font-extrabold pk-accent-text">
                            {fmtKcal(favPreview.kcal)} kkal
                          </span>
                        </div>
                        <div className="text-xs pk-text-secondary">
                          Protein {fmtGram(favPreview.p)} g · Karbo {fmtGram(favPreview.c)} g · Lemak {fmtGram(favPreview.f)} g
                          {favPreview.ml > 0 ? ` · Air ${fmtKcal(favPreview.ml)} ml` : ''}
                        </div>
                        {favPreview.items && favPreview.items.length > 0 && (
                          <ul className="mt-2 pt-2 border-t pk-divider divide-y pk-divider text-xs">
                            {favPreview.items.map((comp, idx) => (
                              <li key={`${comp.name}-${idx}`} className="py-1 flex items-center justify-between gap-2">
                                <span className="pk-text-secondary truncate">
                                  {comp.name}
                                </span>
                                <span className="font-bold pk-text whitespace-nowrap shrink-0">
                                  {fmtGram(comp.grams)} g · {fmtKcal(comp.kcal)} kkal
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : editor.mode === 'edit' && editor.editTab === 'portion' && editor.log ? (
              (() => {
                const log = editor.log;
                const curGramsNum = parseNum(editor.grams);
                const hasValidGrams = Number.isFinite(curGramsNum) && curGramsNum > 0;
                const curN = hasValidGrams && log.base.grams > 0
                  ? portionCount(curGramsNum, log.base.grams)
                  : 1;
                const canStepDown = hasValidGrams && Math.round(curN * 100) / 100 > 1;
                return (
              <>
                <div>
                  <span className="block text-xs font-semibold pk-text-secondary mb-1.5">
                    Jumlah porsi (1 porsi = {fmtGram(log.base.grams)} g)
                  </span>
                  <div className="grid grid-cols-3 gap-2 items-center pk-surface-alt p-1.5 rounded-xl">
                    <button
                      type="button"
                      disabled={!canStepDown}
                      aria-label="Kurangi porsi"
                      onClick={() => {
                        const nextN = stepPortionDown(curN);
                        setEditor({
                          ...editor,
                          grams: fmtNumInput(nextN * log.base.grams),
                        });
                      }}
                      className="min-h-[44px] rounded-lg pk-btn-ghost text-lg font-extrabold disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      −
                    </button>
                    <div
                      className="text-center text-base font-extrabold tabular-nums pk-text"
                      aria-live="polite"
                    >
                      {formatPortionMultiplier(curN)}×
                    </div>
                    <button
                      type="button"
                      aria-label="Tambah porsi"
                      onClick={() => {
                        const nextN = hasValidGrams ? stepPortionUp(curN) : 1;
                        setEditor({
                          ...editor,
                          grams: fmtNumInput(nextN * log.base.grams),
                        });
                      }}
                      className="min-h-[44px] rounded-lg pk-btn-ghost text-lg font-extrabold"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="editor-grams-only"
                    className="block text-xs font-semibold pk-text-secondary mb-1"
                  >
                    Berat porsi (gram)
                  </label>
                  <input
                    id="editor-grams-only"
                    type="text"
                    inputMode="decimal"
                    value={editor.grams}
                    onChange={(e) => setEditor({ ...editor, grams: e.target.value })}
                    className="w-full min-h-[48px] rounded-xl pk-input px-3 text-lg font-bold tabular-nums focus:outline-none"
                  />
                  <p className="text-xs pk-text-muted mt-1.5 tabular-nums">
                    Acuan awal: {fmtGram(log.base.grams)} g = {fmtKcal(log.base.kcal)} kkal. Mengubah gramasi menghitung ulang otomatis tanpa menghilangkan angka acuan.
                  </p>
                </div>

                {editorPortionPreview && (
                  <div className="pk-surface-alt rounded-xl p-3">
                    <div className="flex items-baseline justify-between border-b pk-divider pb-2 mb-2">
                      <span className="text-xs font-semibold pk-text-secondary">
                        Pratinjau Gizi
                      </span>
                      <span className="text-xl font-extrabold tabular-nums pk-accent-text">
                        {fmtKcal(editorPortionPreview.kcal)} kkal
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                      <div>
                        <span className="text-sky-700 dark:text-sky-400 font-semibold">Protein</span>
                        <div className="font-bold text-sm pk-text">
                          {fmtGram(editorPortionPreview.p)} g
                        </div>
                      </div>
                      <div>
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">Karbo</span>
                        <div className="font-bold text-sm pk-text">
                          {fmtGram(editorPortionPreview.c)} g
                        </div>
                      </div>
                      <div>
                        <span className="text-rose-700 dark:text-rose-400 font-semibold">Lemak</span>
                        <div className="font-bold text-sm pk-text">
                          {fmtGram(editorPortionPreview.f)} g
                        </div>
                      </div>
                    </div>
                    {editorPortionPreview.ml > 0 && (
                      <div className="mt-2 pt-2 border-t pk-divider flex items-center justify-between text-xs tabular-nums">
                        <span className="text-sky-700 dark:text-sky-400 font-semibold">
                          Air / kuah
                        </span>
                        <span className="font-bold pk-text">
                          {fmtKcal(editorPortionPreview.ml)} ml
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </>
                );
              })()
            ) : (
              <>
                <div>
                  <label
                    htmlFor="editor-name"
                    className="block text-xs font-semibold pk-text-secondary mb-1"
                  >
                    Nama makanan
                  </label>
                  <input
                    id="editor-name"
                    type="text"
                    maxLength={80}
                    value={editor.name}
                    onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                    placeholder="Contoh: Nasi putih hangat"
                    className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="editor-grams"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Berat (g)
                    </label>
                    <input
                      id="editor-grams"
                      type="text"
                      inputMode="decimal"
                      value={editor.grams}
                      onChange={(e) => setEditor({ ...editor, grams: e.target.value })}
                      className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm tabular-nums focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="editor-kcal"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Kalori (kkal)
                    </label>
                    <input
                      id="editor-kcal"
                      type="text"
                      inputMode="decimal"
                      value={editor.kcal}
                      onChange={(e) => setEditor({ ...editor, kcal: e.target.value })}
                      className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm tabular-nums focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="editor-p"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Protein (g)
                    </label>
                    <input
                      id="editor-p"
                      type="text"
                      inputMode="decimal"
                      value={editor.p}
                      onChange={(e) => setEditor({ ...editor, p: e.target.value })}
                      className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm tabular-nums focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="editor-c"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Karbo (g)
                    </label>
                    <input
                      id="editor-c"
                      type="text"
                      inputMode="decimal"
                      value={editor.c}
                      onChange={(e) => setEditor({ ...editor, c: e.target.value })}
                      className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm tabular-nums focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="editor-f"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Lemak (g)
                    </label>
                    <input
                      id="editor-f"
                      type="text"
                      inputMode="decimal"
                      value={editor.f}
                      onChange={(e) => setEditor({ ...editor, f: e.target.value })}
                      className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm tabular-nums focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="editor-ml"
                    className="block text-xs font-semibold pk-text-secondary mb-1"
                  >
                    Air / kuah (ml, opsional)
                  </label>
                  <input
                    id="editor-ml"
                    type="text"
                    inputMode="decimal"
                    value={editor.ml}
                    onChange={(e) => setEditor({ ...editor, ml: e.target.value })}
                    placeholder="Kosongkan jika makanan padat (0–3000)"
                    className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm tabular-nums focus:outline-none"
                  />
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="editor-group"
                      className="block text-xs font-semibold pk-text-secondary mb-1"
                    >
                      Grup hidangan (opsional)
                    </label>
                    <input
                      id="editor-group"
                      type="text"
                      maxLength={80}
                      value={editor.group}
                      onChange={(e) => setEditor({ ...editor, group: e.target.value })}
                      placeholder="Contoh: Siomay Bandung"
                      className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm focus:outline-none"
                    />
                  </div>
                  {editor.mode === 'edit' && editor.log?.group && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!editor.log) return;
                        await ungroupLog(editor.log.id);
                        setEditor(null);
                      }}
                      className="min-h-[44px] px-3 rounded-xl pk-btn-ghost text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      Lepaskan
                    </button>
                  )}
                </div>

                {editorWarnings.length > 0 && (
                  <div className="pk-surface-alt rounded-xl border border-amber-500/35 p-3 text-xs pk-text flex flex-col gap-1">
                    {editorWarnings.map((w) => (
                      <div key={w} className="flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {editor.mode === 'edit' && editor.log && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveAsFavorite}
                    className="min-h-[44px] px-3 rounded-xl pk-btn-ghost text-xs font-bold flex items-center gap-1.5"
                  >
                    <Star className="w-4 h-4 text-amber-500" />
                    Simpan favorit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!editor.log) return;
                      openMoveModal(
                        editor.log.name,
                        [editor.log],
                        editor.log.meal,
                        !!editor.log.groupId
                      );
                    }}
                    className="min-h-[44px] px-3 rounded-xl pk-btn-ghost text-xs font-bold flex items-center gap-1.5"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                    Pindahkan
                  </button>
                  {editor.editTab === 'portion' && editor.log.groupId && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!editor.log) return;
                        await ungroupLog(editor.log.id);
                        setEditor(null);
                      }}
                      className="min-h-[44px] px-3 rounded-xl pk-btn-ghost text-xs font-bold"
                    >
                      Lepas dari grup
                    </button>
                  )}
                </div>
                {favMessage && (
                  <span className="text-xs font-bold pk-accent-text flex items-center gap-1" role="status">
                    <Check className="w-4 h-4" />
                    {favMessage}
                  </span>
                )}
              </div>
            )}

            {!(editor.mode === 'create' && editor.createTab === 'ai') && formError && (
              <p className="text-sm font-bold pk-danger-text" role="alert">
                {formError}
              </p>
            )}

            {!(editor.mode === 'create' && editor.createTab === 'ai') && (
              <div className="flex items-center justify-between gap-2 pt-3 border-t pk-divider">
                {editor.mode === 'edit' && editor.log ? (
                  <button
                    type="button"
                    onClick={() => editor.log && handleDelete(editor.log)}
                    className="min-h-[44px] px-3 rounded-xl pk-danger-box text-sm font-bold flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                  >
                    <Trash2 className="w-4 h-4" />
                    Hapus
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditor(null)}
                    className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving || (editor.mode === 'create' && editor.createTab === 'favorite' && !selectedFavorite)}
                    className="min-h-[44px] px-5 rounded-xl pk-btn-primary disabled:opacity-50 text-sm font-bold"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      )}
      {/* Panel Bawah Import AI */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-ai-panel-title"
          onClick={closeImportPanel}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-2xl pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe max-h-[92dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b pk-divider pb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl pk-badge-emerald flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 pk-accent-text" />
                </div>
                <h2
                  id="import-ai-panel-title"
                  className="text-lg font-extrabold tracking-tight pk-text truncate"
                >
                  Import AI
                </h2>
              </div>
              <button
                type="button"
                onClick={closeImportPanel}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ImportView
              embedded
              defaultDate={selectedDate}
              sharedImport={sharedImport}
              onManualCopy={onManualCopy}
              onSavedNavigate={(savedDate, savedMeal, savedCount) => {
                onDateChange(savedDate);
                closeImportPanel();
                const mealLabel = savedMeal ? MEAL_LABELS[savedMeal] : '';
                const countLabel = savedCount ? `${savedCount} item ` : '';
                setStatusNotice(
                  `${countLabel}disimpan ke ${mealLabel ? `${mealLabel} · ` : ''}${fmtDateShort(savedDate)} (${savedDate}).`
                );
              }}
            />
          </div>
        </div>
      )}
      {/* Dialog Konfirmasi Favorit */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          onClick={() => setConfirmDialog(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-sm pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe flex flex-col gap-4"
          >
            <h2
              id="confirm-dialog-title"
              className="text-lg font-extrabold tracking-tight pk-text border-b pk-divider pb-2.5"
            >
              {confirmDialog.title}
            </h2>
            <p className="text-sm pk-text-secondary leading-relaxed">
              {confirmDialog.message}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t pk-divider">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  await action();
                }}
                className={`min-h-[44px] px-5 rounded-xl text-sm font-bold ${
                  confirmDialog.danger
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'pk-btn-primary'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
