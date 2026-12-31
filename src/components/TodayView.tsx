import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Layers,
  Plus,
  Search,
  SlidersHorizontal,
  Square,
  Star,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { db } from '../db';
import { localDate, nutrition, targetFor, total, warnings } from '../lib';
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
  saveFavorite,
  scaleGroup,
  shouldShowBackupReminder,
  snoozeBackupReminder,
  ungroupLog,
  updatePortion,
} from '../repo';
import type { FavoriteFood, FavoriteItem, FoodLog, Item, Macro, Meal } from '../types';
import {
  MEAL_LABELS,
  MEAL_ORDER,
  fmtDateFull,
  fmtDateShort,
  fmtGram,
  fmtKcal,
  fmtNumInput,
  shiftDate,
} from '../ui';
import { useBackClose } from '../useBackStack';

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
  createTab: 'manual' | 'favorite';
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
  const [undoState, setUndoState] = useState<{
    kind: 'delete' | 'move';
    label: string;
    logs: FoodLog[];
  } | null>(null);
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

  const openCreate = (meal: Meal = 'breakfast', tab: 'manual' | 'favorite' = 'manual') => {
    setFormError(null);
    setFavMessage(null);
    setFavSearch('');
    setSelectedFavId(null);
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
    });
  };

  const openEdit = (log: FoodLog) => {
    const cur = nutrition(log);
    setFormError(null);
    setFavMessage(null);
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
      return {
        name: l.name,
        base: { grams: l.grams, kcal: cur.kcal, p: cur.p, c: cur.c, f: cur.f },
      };
    });
    const totalGrams = items.reduce((sum, it) => sum + it.base.grams, 0);
    const totalMacros = total(items.map((it) => it.base));
    saveFavoriteWithConfirm(
      entry.groupName,
      {
        grams: totalGrams,
        kcal: totalMacros.kcal,
        p: totalMacros.p,
        c: totalMacros.c,
        f: totalMacros.f,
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
    if (!name || !(grams > 0) || [kcal, p, c, f].some((n) => !Number.isFinite(n) || n < 0)) {
      setFormError('Lengkapi nama dan angka gizi yang valid sebelum menyimpan favorit.');
      return;
    }
    saveFavoriteWithConfirm(
      name,
      { grams, kcal, p, c, f },
      undefined,
      () => setFavMessage('Tersimpan ke makanan favorit.'),
      (msg) => setFormError(msg)
    );
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor || saving) return;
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

      const item: Item = {
        name,
        grams: gramsVal,
        kcal: kcalVal,
        p: pVal,
        c: cVal,
        f: fVal,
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
    const toRestore = undoState.logs;
    setUndoState(null);
    await db.foodLogs.bulkPut(toRestore);
  };

  const remainingKcal = activeTarget ? activeTarget.kcal - dayMacros.kcal : null;
  const isOver = remainingKcal !== null && remainingKcal < 0;

  const editorPortionPreview = useMemo(() => {
    if (!editor || editor.mode !== 'edit' || !editor.log) return null;
    const g = parseNum(editor.grams);
    if (!(g > 0 && Number.isFinite(g))) return null;
    return nutrition({ ...editor.log, grams: g });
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

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
      {backupReminder.show && (
        <div
          className="md:col-span-12 border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-wrap items-center justify-between gap-3"
          role="region"
          aria-label="Pengingat backup"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-neutral-950 dark:text-neutral-100" />
            <div className="min-w-0">
              <div className="text-sm font-black text-neutral-950 dark:text-neutral-50">
                Waktunya backup data
              </div>
              <p className="text-xs text-neutral-700 dark:text-neutral-300 mt-0.5">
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
              className="min-h-[44px] px-3 border border-neutral-950 dark:border-neutral-300 text-xs font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap"
            >
              Ingatkan besok
            </button>
            <button
              type="button"
              onClick={() => void handleQuickBackup()}
              className="min-h-[44px] px-4 bg-[#15803d] hover:bg-[#166534] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Backup sekarang
            </button>
          </div>
        </div>
      )}

      {/* Kolom Kiri: Pemilih tanggal + Label Nilai Gizi Harian */}
      <section className="md:col-span-5 md:sticky md:top-18 flex flex-col gap-4">
        <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-300 dark:border-neutral-700">
            <button
              type="button"
              onClick={() => onDateChange(shiftDate(selectedDate, -1))}
              aria-label="Hari sebelumnya"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-950 dark:border-neutral-300 text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="flex flex-col items-center min-w-0 flex-1">
              <label htmlFor="today-date-input" className="sr-only">
                Pilih tanggal
              </label>
              <input
                id="today-date-input"
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && onDateChange(e.target.value)}
                className="min-h-[44px] w-full max-w-[190px] text-center bg-transparent text-sm font-bold tabular-nums text-neutral-950 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 px-2 focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>

            <button
              type="button"
              onClick={() => onDateChange(shiftDate(selectedDate, 1))}
              aria-label="Hari berikutnya"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-950 dark:border-neutral-300 text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 pb-2">
            <div className="min-w-0">
              <h1 className="text-2xl font-black tracking-tight text-neutral-950 dark:text-neutral-50 leading-none">
                Informasi Gizi
              </h1>
              <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-1 truncate">
                {fmtDateFull(selectedDate)}
              </p>
            </div>
            {selectedDate !== today && (
              <button
                type="button"
                onClick={() => onDateChange(today)}
                className="min-h-[44px] px-3 border border-neutral-950 dark:border-neutral-300 text-xs font-bold whitespace-nowrap shrink-0 text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Ke Hari Ini
              </button>
            )}
          </div>

          <div className="border-t-[8px] border-neutral-950 dark:border-neutral-200 pt-3 pb-3">
            {activeTarget ? (
              <>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                    {isOver ? 'Kelebihan Kalori' : 'Sisa Kalori'}
                  </span>
                  <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400 tabular-nums">
                    Target {fmtKcal(activeTarget.kcal)} kkal
                  </span>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span
                    className={`text-5xl font-black tracking-tight tabular-nums leading-none ${
                      isOver
                        ? 'text-neutral-950 dark:text-neutral-50 underline decoration-4 decoration-neutral-950 dark:decoration-neutral-200'
                        : 'text-[#15803d] dark:text-[#22c55e]'
                    }`}
                  >
                    {fmtKcal(Math.abs(remainingKcal ?? 0))}
                  </span>
                  <span className="text-base font-bold text-neutral-700 dark:text-neutral-300">
                    kkal
                  </span>
                </div>
                {isOver && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-bold text-neutral-950 dark:text-neutral-100">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Melebihi target harian
                  </p>
                )}
                <div className="mt-3 flex items-center justify-between text-sm pt-2 border-t border-neutral-300 dark:border-neutral-700 tabular-nums">
                  <span className="text-neutral-600 dark:text-neutral-300">Dikonsumsi</span>
                  <span className="font-bold text-neutral-950 dark:text-neutral-100">
                    {fmtKcal(dayMacros.kcal)} kkal
                    <span className="text-neutral-500 dark:text-neutral-400 font-normal">
                      {' '}
                      ·{' '}
                      {activeTarget.kcal > 0
                        ? `${Math.round((dayMacros.kcal / activeTarget.kcal) * 100)}%`
                        : '0%'}
                    </span>
                  </span>
                </div>
                <div className="mt-2 h-2.5 w-full bg-neutral-200 dark:bg-neutral-800 border border-neutral-950/20 dark:border-neutral-600 overflow-hidden">
                  <div
                    className={`h-full transition-transform origin-left ${
                      isOver ? 'bg-neutral-950 dark:bg-neutral-100' : 'bg-[#15803d] dark:bg-[#22c55e]'
                    }`}
                    style={{
                      width: '100%',
                      transform: `scaleX(${Math.min(
                        1,
                        activeTarget.kcal > 0 ? dayMacros.kcal / activeTarget.kcal : 0
                      )})`,
                    }}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                  Total Dikonsumsi
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-5xl font-black tracking-tight tabular-nums leading-none text-neutral-950 dark:text-neutral-50">
                    {fmtKcal(dayMacros.kcal)}
                  </span>
                  <span className="text-base font-bold text-neutral-700 dark:text-neutral-300">
                    kkal
                  </span>
                </div>
                <div className="mt-3 pt-2 border-t border-neutral-300 dark:border-neutral-700 flex items-center justify-between gap-2">
                  <span className="text-xs text-neutral-600 dark:text-neutral-300">
                    Target harian belum diatur.
                  </span>
                  <button
                    type="button"
                    onClick={onGoToSettings}
                    className="min-h-[44px] px-3 text-xs font-bold text-[#15803d] dark:text-[#22c55e] underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    Atur target
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="border-t-4 border-neutral-950 dark:border-neutral-200 pt-2 divide-y divide-neutral-300 dark:divide-neutral-700">
            {macroRows.map((m) => {
              const ratio = m.target && m.target > 0 ? m.value / m.target : 0;
              const pct = m.target && m.target > 0 ? Math.round(ratio * 100) : null;
              const overMacro = m.target !== null && m.value > m.target;
              return (
                <div key={m.label} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
                    <span className="font-bold text-neutral-950 dark:text-neutral-100">
                      {m.label}
                    </span>
                    <span className="text-neutral-950 dark:text-neutral-100">
                      <span className="font-bold">{fmtGram(m.value)} g</span>
                      {m.target !== null && (
                        <span className="text-neutral-600 dark:text-neutral-400">
                          {' '}
                          / {fmtGram(m.target)} g · {pct}%
                        </span>
                      )}
                    </span>
                  </div>
                  {m.target !== null && (
                    <div className="mt-1.5 h-2 w-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className={`h-full origin-left ${
                          overMacro
                            ? 'bg-neutral-950 dark:bg-neutral-100'
                            : 'bg-[#15803d] dark:bg-[#22c55e]'
                        }`}
                        style={{
                          width: '100%',
                          transform: `scaleX(${Math.min(1, ratio)})`,
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => openCreate('breakfast', 'manual')}
              className="min-h-[56px] sm:min-h-[48px] px-1.5 py-2 bg-[#15803d] hover:bg-[#166534] text-white font-bold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Tambah Manual</span>
            </button>
            <button
              type="button"
              onClick={openImportPanel}
              className="min-h-[56px] sm:min-h-[48px] px-1.5 py-2 border-2 border-[#15803d] dark:border-[#22c55e] text-[#15803d] dark:text-[#22c55e] hover:bg-[#15803d]/10 font-bold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-colors"
            >
              <FileCode2 className="w-4 h-4 shrink-0" />
              <span>Import AI</span>
            </button>
            <button
              type="button"
              onClick={() => openCreate('breakfast', 'favorite')}
              className="min-h-[56px] sm:min-h-[48px] px-1.5 py-2 border-2 border-neutral-950 dark:border-neutral-200 text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-bold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-colors"
            >
              <Star className="w-4 h-4 shrink-0" />
              <span>Favorit ({favorites?.length ?? 0})</span>
            </button>
          </div>
        </div>
      </section>

      {/* Kolom Kanan: Daftar per Waktu Makan */}
      <section className="md:col-span-7 flex flex-col gap-5">
        {isLoading ? (
          <div className="border border-neutral-300 dark:border-neutral-700 p-6 text-sm text-neutral-600 dark:text-neutral-300">
            Memuat catatan harian...
          </div>
        ) : (
          MEAL_ORDER.map((meal) => {
            const mealLogs = grouped[meal];
            const mealEntries = buildMealEntries(mealLogs);
            const yMealLogs = yesterdayGrouped[meal];
            const sub = total(mealLogs.map((l) => nutrition(l)));
            const hasActions = yMealLogs.length > 0 || mealLogs.length >= 1;
            return (
              <div
                key={meal}
                className="border-t-2 border-b border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18]"
              >
                <div className="px-4 py-2 border-b border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1a221e] flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <h2 className="text-base font-black text-neutral-950 dark:text-neutral-50">
                          {MEAL_LABELS[meal]}
                        </h2>
                        <span className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
                          {mealLogs.length} item
                        </span>
                      </div>
                      {mealLogs.length > 0 && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums mt-0.5">
                          P {fmtGram(sub.p)} g · K {fmtGram(sub.c)} g · L {fmtGram(sub.f)} g
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-base font-black tabular-nums text-neutral-950 dark:text-neutral-100">
                        {fmtKcal(sub.kcal)} kkal
                      </span>
                      <button
                        type="button"
                        onClick={() => openCreate(meal, 'manual')}
                        aria-label={`Tambah makanan ke ${MEAL_LABELS[meal]}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-950 dark:border-neutral-400 text-neutral-950 dark:text-neutral-100 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {hasActions && (
                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 dark:border-neutral-700 pt-1.5">
                      {mealLogs.length >= 1 && (
                        <button
                          type="button"
                          onClick={() => openMoveModal(MEAL_LABELS[meal], mealLogs, meal, false)}
                          className="min-h-[44px] px-3 text-xs font-bold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <ArrowRightLeft className="w-4 h-4" />
                          Pindahkan
                        </button>
                      )}
                      {mealLogs.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => openMergeModal(meal)}
                          className="min-h-[44px] px-3 text-xs font-bold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Layers className="w-4 h-4" />
                          Gabungkan
                        </button>
                      )}
                      {yMealLogs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => openCopyFromYesterday(meal)}
                          className="min-h-[44px] px-3 text-xs font-bold text-[#15803d] dark:text-[#22c55e] hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Copy className="w-4 h-4" />
                          Salin dari kemarin ({yMealLogs.length})
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {mealEntries.length === 0 ? (
                  <p className="px-4 py-4 text-sm text-neutral-500 dark:text-neutral-400">
                    Belum ada catatan.
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {mealEntries.map((entry) => {
                      if (entry.kind === 'single') {
                        const log = entry.log;
                        const n = nutrition(log);
                        return (
                          <li key={log.id}>
                            <button
                              type="button"
                              onClick={() => openEdit(log)}
                              className="w-full min-h-[60px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#1e2722] transition-colors"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-sm text-neutral-950 dark:text-neutral-100 truncate">
                                  {log.name}
                                </div>
                                <div className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums mt-0.5">
                                  {fmtGram(log.grams)} g · P {fmtGram(n.p)} g · K {fmtGram(n.c)} g · L {fmtGram(n.f)} g
                                  {log.source === 'ai-import' ? ' · Import AI' : ' · Manual'}
                                </div>
                              </div>
                              <div className="text-right shrink-0 tabular-nums">
                                <div className="text-base font-black text-neutral-950 dark:text-neutral-100">
                                  {fmtKcal(n.kcal)}
                                </div>
                                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                                  kkal
                                </div>
                              </div>
                            </button>
                          </li>
                        );
                      }

                      const isExpanded = !!expandedGroups[entry.groupId];
                      return (
                        <li key={`group-${entry.groupId}`} className="bg-white dark:bg-[#151b18]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedGroups((prev) => ({
                                ...prev,
                                [entry.groupId]: !prev[entry.groupId],
                              }))
                            }
                            aria-expanded={isExpanded}
                            className="w-full min-h-[64px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#1e2722] transition-colors"
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <ChevronDown
                                className={`w-5 h-5 shrink-0 mt-0.5 text-neutral-700 dark:text-neutral-300 transition-transform ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-black text-sm text-neutral-950 dark:text-neutral-50 truncate">
                                  {entry.groupName}
                                </div>
                                <div className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums mt-0.5">
                                  {entry.logs.length} komponen · {fmtGram(entry.totalGrams)} g · P {fmtGram(entry.macros.p)} g · K {fmtGram(entry.macros.c)} g · L {fmtGram(entry.macros.f)} g
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              <div className="text-base font-black text-[#15803d] dark:text-[#22c55e]">
                                {fmtKcal(entry.macros.kcal)}
                              </div>
                              <div className="text-xs text-neutral-500 dark:text-neutral-400">
                                kkal
                              </div>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#111613]">
                              <div className="px-4 py-1.5 flex flex-wrap items-center justify-end gap-2 border-b border-neutral-200 dark:border-neutral-800">
                                <button
                                  type="button"
                                  onClick={() => void handleSaveGroupAsFavorite(entry)}
                                  className="min-h-[44px] px-3 text-xs font-bold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <Star className="w-4 h-4" />
                                  Simpan favorit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openMoveModal(entry.groupName, entry.logs, meal, false)}
                                  className="min-h-[44px] px-3 text-xs font-bold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <ArrowRightLeft className="w-4 h-4" />
                                  Pindahkan
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openGroupModal(entry)}
                                  className="min-h-[44px] px-3 text-xs font-bold text-[#15803d] dark:text-[#22c55e] hover:bg-neutral-200/70 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <SlidersHorizontal className="w-4 h-4" />
                                  Ubah porsi grup
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGroup(entry)}
                                  className="min-h-[44px] px-3 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <Trash2 className="w-4 h-4" />
                                  Hapus grup
                                </button>
                              </div>

                              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                                {entry.logs.map((log) => {
                                  const n = nutrition(log);
                                  return (
                                    <li key={log.id}>
                                      <button
                                        type="button"
                                        onClick={() => openEdit(log)}
                                        className="w-full min-h-[54px] pl-11 pr-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-neutral-100 dark:hover:bg-[#1a221e] transition-colors"
                                      >
                                        <div className="min-w-0 flex-1">
                                          <div className="font-bold text-sm text-neutral-900 dark:text-neutral-100 truncate">
                                            {log.name}
                                          </div>
                                          <div className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums mt-0.5">
                                            {fmtGram(log.grams)} g · P {fmtGram(n.p)} g · K {fmtGram(n.c)} g · L {fmtGram(n.f)} g
                                          </div>
                                        </div>
                                        <div className="text-right shrink-0 tabular-nums text-sm font-bold text-neutral-900 dark:text-neutral-100">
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
          })
        )}
      </section>

      {/* Banner Urungkan Hapus / Pindah */}
      {undoState && (
        <div
          className="fixed bottom-20 left-4 right-4 md:left-auto md:right-6 md:max-w-sm z-40 border-2 border-neutral-950 dark:border-neutral-200 bg-neutral-950 dark:bg-neutral-100 text-white dark:text-neutral-950 px-4 py-2 flex items-center justify-between gap-3"
          role="status"
        >
          <span className="text-sm font-medium truncate">
            {undoState.kind === 'move' ? 'Dipindahkan' : 'Dihapus'}: {undoState.label}
            {undoState.logs.length > 1 ? ` (${undoState.logs.length} item)` : ''}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              className="min-h-[44px] px-3 text-sm font-bold text-[#4ade80] dark:text-[#15803d] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Undo2 className="w-4 h-4" />
              Urungkan
            </button>
            <button
              type="button"
              onClick={() => setUndoState(null)}
              aria-label="Tutup pemberitahuan"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-neutral-300 dark:text-neutral-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Modal Pindahkan Catatan */}
      {moveModal && (
        <div
          className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-modal-title"
          onClick={() => setMoveModal(null)}
        >
          <form
            onSubmit={handleConfirmMove}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-neutral-950 dark:border-neutral-200 pb-3">
              <div className="min-w-0">
                <h2
                  id="move-modal-title"
                  className="text-lg font-black text-neutral-950 dark:text-neutral-50 truncate"
                >
                  Pindahkan Catatan
                </h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 truncate">
                  {moveModal.label}
                  {moveModal.logs.length > 1 ? ` (${moveModal.logs.length} item)` : ''} · dari{' '}
                  {fmtDateShort(moveModal.sourceDate)} ({MEAL_LABELS[moveModal.sourceMeal]})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoveModal(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-300 dark:border-neutral-700 text-neutral-950 dark:text-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {moveModal.detachGroup && (
              <div className="border border-neutral-950 dark:border-neutral-300 bg-neutral-100 dark:bg-[#0d110f] p-3 text-xs font-medium text-neutral-900 dark:text-neutral-100">
                Karena hanya satu komponen grup yang dipindahkan, item ini akan dilepaskan dari grupnya.
              </div>
            )}

            <div>
              <label
                htmlFor="move-target-date"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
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
                className="w-full min-h-[48px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>

            <div>
              <label
                htmlFor="move-target-meal"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Waktu makan tujuan
              </label>
              <select
                id="move-target-meal"
                value={moveModal.targetMeal}
                onChange={(e) =>
                  setMoveModal({ ...moveModal, targetMeal: e.target.value as Meal, error: null })
                }
                className="w-full min-h-[48px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              >
                {MEAL_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {MEAL_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            {moveModal.error && (
              <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
                {moveModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-300 dark:border-neutral-700">
              <button
                type="button"
                onClick={() => setMoveModal(null)}
                className="min-h-[44px] px-4 border border-neutral-300 dark:border-neutral-700 text-sm font-bold text-neutral-900 dark:text-neutral-100"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 bg-[#15803d] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold"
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
          className="fixed bottom-20 left-4 right-4 md:left-auto md:right-6 md:max-w-sm z-40 border-2 border-neutral-950 dark:border-neutral-200 bg-neutral-950 dark:bg-neutral-100 text-white dark:text-neutral-950 px-4 py-2 flex items-center justify-between gap-3"
          role="status"
        >
          <span className="text-sm font-medium flex items-center gap-2 min-w-0">
            <Check className="w-4 h-4 text-[#4ade80] dark:text-[#15803d] shrink-0" />
            <span className="leading-snug">{statusNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Tutup pemberitahuan"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-neutral-300 dark:text-neutral-600 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Modal Ubah Porsi Grup */}
      {groupModal && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="group-scale-title"
          onClick={() => setGroupModal(null)}
        >
          <form
            onSubmit={handleSaveGroupScale}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe max-h-[92dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-neutral-950 dark:border-neutral-200 pb-3">
              <div className="min-w-0">
                <h2
                  id="group-scale-title"
                  className="text-lg font-black text-neutral-950 dark:text-neutral-50 truncate"
                >
                  Ubah Porsi Grup
                </h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
                  {groupModal.logs.length} komponen · saat ini {fmtGram(groupModal.currentTotalGrams)} g
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGroupModal(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-300 dark:border-neutral-700 text-neutral-950 dark:text-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label
                htmlFor="group-rename-input"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Nama hidangan / grup
              </label>
              <input
                id="group-rename-input"
                type="text"
                maxLength={80}
                value={groupModal.rename}
                onChange={(e) => setGroupModal({ ...groupModal, rename: e.target.value })}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>

            <div>
              <label
                htmlFor="group-total-grams"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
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
                className="w-full min-h-[48px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-lg font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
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
                    className="min-h-[44px] border border-neutral-950 dark:border-neutral-400 text-xs font-bold tabular-nums text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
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
                className="mt-2 min-h-[44px] px-3 border border-neutral-300 dark:border-neutral-700 text-xs font-bold text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Kembalikan ke porsi acuan awal
              </button>
            </div>

            {groupModalPreview?.valid && (
              <div className="border border-neutral-950 dark:border-neutral-400 bg-neutral-50 dark:bg-[#0d110f] p-3 flex flex-col gap-2">
                <div className="flex items-baseline justify-between border-b border-neutral-300 dark:border-neutral-700 pb-2 tabular-nums">
                  <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    Pratinjau ({fmtGram(groupModalPreview.totalGrams)} g
                    {groupModal.resetToBase
                      ? ' · acuan awal'
                      : groupModalPreview.factor
                      ? ` · ${String(Math.round(groupModalPreview.factor * 100) / 100).replace('.', ',')}×`
                      : ''}
                    )
                  </span>
                  <span className="text-lg font-black text-[#15803d] dark:text-[#22c55e]">
                    {fmtKcal(groupModalPreview.macros.kcal)} kkal
                  </span>
                </div>
                <div className="text-xs text-neutral-700 dark:text-neutral-300 tabular-nums">
                  Protein {fmtGram(groupModalPreview.macros.p)} g · Karbo{' '}
                  {fmtGram(groupModalPreview.macros.c)} g · Lemak{' '}
                  {fmtGram(groupModalPreview.macros.f)} g
                </div>
                <ul className="divide-y divide-neutral-200 dark:divide-neutral-800 text-xs tabular-nums pt-1">
                  {groupModalPreview.items.map(({ log, nextGrams, macros }) => (
                    <li key={log.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-neutral-800 dark:text-neutral-200 truncate">
                        {log.name}
                      </span>
                      <span className="font-bold text-neutral-950 dark:text-neutral-100 whitespace-nowrap shrink-0">
                        {fmtGram(nextGrams)} g · {fmtKcal(macros.kcal)} kkal
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {groupModal.error && (
              <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
                {groupModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-300 dark:border-neutral-700">
              <button
                type="button"
                onClick={() => setGroupModal(null)}
                className="min-h-[44px] px-4 border border-neutral-300 dark:border-neutral-700 text-sm font-bold text-neutral-900 dark:text-neutral-100"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || !groupModalPreview?.valid}
                className="min-h-[44px] px-5 bg-[#15803d] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold"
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
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="merge-modal-title"
          onClick={() => setMergeModal(null)}
        >
          <form
            onSubmit={handleConfirmMerge}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe max-h-[90dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-neutral-950 dark:border-neutral-200 pb-3">
              <div className="min-w-0">
                <h2
                  id="merge-modal-title"
                  className="text-lg font-black text-neutral-950 dark:text-neutral-50 truncate"
                >
                  Gabungkan {MEAL_LABELS[mergeModal.meal]}
                </h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Pilih minimal 2 item untuk dijadikan satu grup hidangan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMergeModal(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-300 dark:border-neutral-700 text-neutral-950 dark:text-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label
                htmlFor="merge-group-name"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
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
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>

            <ul className="divide-y divide-neutral-300 dark:divide-neutral-700 border-t border-b border-neutral-950 dark:border-neutral-300">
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
                      className="w-full min-h-[56px] py-2.5 flex items-center gap-3 text-left"
                    >
                      {checked ? (
                        <CheckSquare className="w-6 h-6 text-[#15803d] dark:text-[#22c55e] shrink-0" />
                      ) : (
                        <Square className="w-6 h-6 text-neutral-400 shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-neutral-950 dark:text-neutral-100 truncate">
                          {log.name}
                        </div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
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
              <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
                {mergeModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMergeModal(null)}
                className="min-h-[44px] px-4 border border-neutral-400 dark:border-neutral-600 text-sm font-bold text-neutral-900 dark:text-neutral-100"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || mergeModal.selectedIds.length < 2}
                className="min-h-[44px] px-5 bg-[#15803d] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold"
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
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="copy-preview-title"
          onClick={() => setCopyPreview(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe max-h-[90dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-neutral-950 dark:border-neutral-200 pb-3">
              <div className="min-w-0">
                <h2
                  id="copy-preview-title"
                  className="text-lg font-black text-neutral-950 dark:text-neutral-50 truncate"
                >
                  Salin {MEAL_LABELS[copyPreview.meal]}
                </h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Dari {fmtDateShort(yesterday)} ke {fmtDateShort(selectedDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCopyPreview(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-300 dark:border-neutral-700 text-neutral-950 dark:text-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {grouped[copyPreview.meal].length > 0 && (
              <div
                className="border-2 border-neutral-950 dark:border-neutral-200 bg-neutral-100 dark:bg-[#0d110f] p-3 flex items-start gap-2 text-xs font-bold text-neutral-950 dark:text-neutral-100"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {MEAL_LABELS[copyPreview.meal]} pada {fmtDateShort(selectedDate)} sudah berisi{' '}
                  {grouped[copyPreview.meal].length} item. Item terpilih akan ditambahkan sebagai catatan manual baru.
                </span>
              </div>
            )}

            <ul className="divide-y divide-neutral-300 dark:divide-neutral-700 border-t border-b border-neutral-950 dark:border-neutral-300">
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
                      className={`w-full min-h-[56px] py-2.5 flex items-center gap-3 text-left ${
                        entry.checked ? '' : 'opacity-50'
                      }`}
                    >
                      {entry.checked ? (
                        <CheckSquare className="w-6 h-6 text-[#15803d] dark:text-[#22c55e] shrink-0" />
                      ) : (
                        <Square className="w-6 h-6 text-neutral-400 shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-neutral-950 dark:text-neutral-100 truncate">
                          {entry.log.name}
                        </div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
                          {fmtGram(entry.log.grams)} g · P {fmtGram(n.p)} g · K {fmtGram(n.c)} g · L {fmtGram(n.f)} g
                          {entry.log.group ? ` · Grup: ${entry.log.group}` : ''}
                        </div>
                      </div>
                      <span className="text-sm font-black tabular-nums text-neutral-950 dark:text-neutral-100 shrink-0">
                        {fmtKcal(n.kcal)} kkal
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between text-sm tabular-nums">
              <span className="text-neutral-600 dark:text-neutral-400">
                {copySummary.count} item dipilih
              </span>
              <span className="font-black text-neutral-950 dark:text-neutral-100">
                {fmtKcal(copySummary.macros.kcal)} kkal
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCopyPreview(null)}
                className="min-h-[44px] px-4 border border-neutral-400 dark:border-neutral-600 text-sm font-bold text-neutral-900 dark:text-neutral-100"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving || copySummary.count === 0}
                onClick={handleConfirmCopy}
                className="min-h-[44px] px-5 bg-[#15803d] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold"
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
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="food-editor-title"
          onClick={() => setEditor(null)}
        >
          <form
            onSubmit={handleSaveEditor}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe max-h-[92dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-neutral-950 dark:border-neutral-200 pb-3">
              <h2
                id="food-editor-title"
                className="text-lg font-black text-neutral-950 dark:text-neutral-50 truncate"
              >
                {editor.mode === 'create' ? 'Tambah Makanan' : editor.log?.name}
              </h2>
              <button
                type="button"
                onClick={() => setEditor(null)}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-300 dark:border-neutral-700 text-neutral-950 dark:text-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editor.mode === 'create' && (
              <div className="grid grid-cols-2 border border-neutral-950 dark:border-neutral-300">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setEditor({ ...editor, createTab: 'manual' });
                  }}
                  className={`min-h-[44px] text-sm font-bold ${
                    editor.createTab === 'manual'
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  Manual
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setEditor({ ...editor, createTab: 'favorite' });
                  }}
                  className={`min-h-[44px] text-sm font-bold ${
                    editor.createTab === 'favorite'
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  Dari Favorit ({favorites?.length ?? 0})
                </button>
              </div>
            )}

            {editor.mode === 'edit' && (
              <div className="grid grid-cols-2 border border-neutral-950 dark:border-neutral-300">
                <button
                  type="button"
                  onClick={() => setEditor({ ...editor, editTab: 'portion' })}
                  className={`min-h-[44px] text-sm font-bold ${
                    editor.editTab === 'portion'
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'bg-transparent text-neutral-800 dark:text-neutral-200'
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
                    });
                  }}
                  className={`min-h-[44px] text-sm font-bold ${
                    editor.editTab === 'correct'
                      ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                      : 'bg-transparent text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  Koreksi Gizi
                </button>
              </div>
            )}

            <div>
              <label
                htmlFor="editor-meal"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Waktu makan
              </label>
              <select
                id="editor-meal"
                value={editor.meal}
                onChange={(e) => setEditor({ ...editor, meal: e.target.value as Meal })}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              >
                {MEAL_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {MEAL_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            {editor.mode === 'create' && editor.createTab === 'favorite' ? (
              <>
                <div className="relative">
                  <label htmlFor="fav-search" className="sr-only">
                    Cari makanan favorit
                  </label>
                  <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="fav-search"
                    type="search"
                    value={favSearch}
                    onChange={(e) => setFavSearch(e.target.value)}
                    placeholder="Cari makanan favorit..."
                    className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                  />
                </div>

                {(favorites?.length ?? 0) === 0 ? (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400 border border-dashed border-neutral-300 dark:border-neutral-700 p-4 text-center">
                    Belum ada makanan favorit. Ketuk item di Hari Ini lalu pilih “Simpan favorit”.
                  </p>
                ) : filteredFavorites.length === 0 ? (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400 p-3 text-center">
                    Tidak ada favorit yang cocok dengan “{favSearch}”.
                  </p>
                ) : (
                  <ul className="max-h-52 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800 border border-neutral-950 dark:border-neutral-400">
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
                            className={`flex-1 min-h-[52px] px-3 py-2 text-left flex flex-col justify-center ${
                              active
                                ? 'bg-[#15803d]/10 dark:bg-[#22c55e]/15'
                                : 'hover:bg-neutral-50 dark:hover:bg-[#1e2722]'
                            }`}
                          >
                            <span className="text-sm font-bold text-neutral-950 dark:text-neutral-100 truncate">
                              {fav.name}
                            </span>
                            <span className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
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
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center border-l border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-100"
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
                        className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                      >
                        {selectedFavorite.items?.length ? 'Total gramasi (g)' : 'Gramasi (g)'}
                      </label>
                      <input
                        id="fav-grams"
                        type="text"
                        inputMode="decimal"
                        value={editor.grams}
                        onChange={(e) => setEditor({ ...editor, grams: e.target.value })}
                        className="w-full min-h-[48px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-lg font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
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
                              className="min-h-[44px] border border-neutral-950 dark:border-neutral-400 text-xs font-bold tabular-nums text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                              {String(mult).replace('.', ',')}×
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    {favPreview && (
                      <div className="border border-neutral-950 dark:border-neutral-400 p-3 bg-neutral-50 dark:bg-[#0d110f] tabular-nums">
                        <div className="flex items-baseline justify-between border-b border-neutral-300 dark:border-neutral-700 pb-1.5 mb-2">
                          <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                            {selectedFavorite.name}
                          </span>
                          <span className="text-lg font-black text-[#15803d] dark:text-[#22c55e]">
                            {fmtKcal(favPreview.kcal)} kkal
                          </span>
                        </div>
                        <div className="text-xs text-neutral-700 dark:text-neutral-300">
                          Protein {fmtGram(favPreview.p)} g · Karbo {fmtGram(favPreview.c)} g · Lemak {fmtGram(favPreview.f)} g
                        </div>
                        {favPreview.items && favPreview.items.length > 0 && (
                          <ul className="mt-2 pt-2 border-t border-neutral-300 dark:border-neutral-700 divide-y divide-neutral-200 dark:divide-neutral-800 text-xs">
                            {favPreview.items.map((comp, idx) => (
                              <li key={`${comp.name}-${idx}`} className="py-1 flex items-center justify-between gap-2">
                                <span className="text-neutral-800 dark:text-neutral-200 truncate">
                                  {comp.name}
                                </span>
                                <span className="font-bold text-neutral-950 dark:text-neutral-100 whitespace-nowrap shrink-0">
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
              <>
                <div>
                  <label
                    htmlFor="editor-grams-only"
                    className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                  >
                    Berat porsi (gram)
                  </label>
                  <input
                    id="editor-grams-only"
                    type="text"
                    inputMode="decimal"
                    value={editor.grams}
                    onChange={(e) => setEditor({ ...editor, grams: e.target.value })}
                    className="w-full min-h-[48px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-lg font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                  />
                  <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 tabular-nums">
                    Acuan awal: {fmtGram(editor.log.base.grams)} g = {fmtKcal(editor.log.base.kcal)} kkal. Mengubah gramasi menghitung ulang otomatis tanpa menghilangkan angka acuan.
                  </p>
                </div>

                {editorPortionPreview && (
                  <div className="border border-neutral-950 dark:border-neutral-400 p-3 bg-neutral-50 dark:bg-[#0d110f]">
                    <div className="flex items-baseline justify-between border-b border-neutral-300 dark:border-neutral-700 pb-2 mb-2">
                      <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                        Pratinjau Gizi
                      </span>
                      <span className="text-xl font-black tabular-nums text-[#15803d] dark:text-[#22c55e]">
                        {fmtKcal(editorPortionPreview.kcal)} kkal
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                      <div>
                        <span className="text-neutral-600 dark:text-neutral-400">Protein</span>
                        <div className="font-bold text-sm text-neutral-950 dark:text-neutral-100">
                          {fmtGram(editorPortionPreview.p)} g
                        </div>
                      </div>
                      <div>
                        <span className="text-neutral-600 dark:text-neutral-400">Karbo</span>
                        <div className="font-bold text-sm text-neutral-950 dark:text-neutral-100">
                          {fmtGram(editorPortionPreview.c)} g
                        </div>
                      </div>
                      <div>
                        <span className="text-neutral-600 dark:text-neutral-400">Lemak</span>
                        <div className="font-bold text-sm text-neutral-950 dark:text-neutral-100">
                          {fmtGram(editorPortionPreview.f)} g
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="editor-name"
                    className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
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
                    className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="editor-grams"
                      className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Berat (g)
                    </label>
                    <input
                      id="editor-grams"
                      type="text"
                      inputMode="decimal"
                      value={editor.grams}
                      onChange={(e) => setEditor({ ...editor, grams: e.target.value })}
                      className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="editor-kcal"
                      className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Kalori (kkal)
                    </label>
                    <input
                      id="editor-kcal"
                      type="text"
                      inputMode="decimal"
                      value={editor.kcal}
                      onChange={(e) => setEditor({ ...editor, kcal: e.target.value })}
                      className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="editor-p"
                      className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Protein (g)
                    </label>
                    <input
                      id="editor-p"
                      type="text"
                      inputMode="decimal"
                      value={editor.p}
                      onChange={(e) => setEditor({ ...editor, p: e.target.value })}
                      className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="editor-c"
                      className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Karbo (g)
                    </label>
                    <input
                      id="editor-c"
                      type="text"
                      inputMode="decimal"
                      value={editor.c}
                      onChange={(e) => setEditor({ ...editor, c: e.target.value })}
                      className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="editor-f"
                      className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Lemak (g)
                    </label>
                    <input
                      id="editor-f"
                      type="text"
                      inputMode="decimal"
                      value={editor.f}
                      onChange={(e) => setEditor({ ...editor, f: e.target.value })}
                      className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="editor-group"
                      className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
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
                      className="w-full min-h-[44px] border border-neutral-400 dark:border-neutral-600 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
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
                      className="min-h-[44px] px-3 border border-neutral-400 dark:border-neutral-600 text-xs font-bold text-neutral-800 dark:text-neutral-200 whitespace-nowrap shrink-0"
                    >
                      Lepaskan
                    </button>
                  )}
                </div>

                {editorWarnings.length > 0 && (
                  <div className="border border-neutral-950 dark:border-neutral-300 bg-neutral-100 dark:bg-[#0d110f] p-3 text-xs text-neutral-900 dark:text-neutral-100 flex flex-col gap-1">
                    {editorWarnings.map((w) => (
                      <div key={w} className="flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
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
                    className="min-h-[44px] px-3 border border-neutral-950 dark:border-neutral-300 text-xs font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5"
                  >
                    <Star className="w-4 h-4" />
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
                    className="min-h-[44px] px-3 border border-neutral-950 dark:border-neutral-300 text-xs font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5"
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
                      className="min-h-[44px] px-3 border border-neutral-400 dark:border-neutral-600 text-xs font-bold text-neutral-700 dark:text-neutral-300"
                    >
                      Lepas dari grup
                    </button>
                  )}
                </div>
                {favMessage && (
                  <span className="text-xs font-bold text-[#15803d] dark:text-[#22c55e] flex items-center gap-1" role="status">
                    <Check className="w-4 h-4" />
                    {favMessage}
                  </span>
                )}
              </div>
            )}

            {formError && (
              <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-300 dark:border-neutral-700">
              {editor.mode === 'edit' && editor.log ? (
                <button
                  type="button"
                  onClick={() => editor.log && handleDelete(editor.log)}
                  className="min-h-[44px] px-3 border border-neutral-950 dark:border-neutral-400 text-neutral-950 dark:text-neutral-100 text-sm font-bold flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800"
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
                  className="min-h-[44px] px-4 border border-neutral-300 dark:border-neutral-700 text-sm font-bold text-neutral-900 dark:text-neutral-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || (editor.mode === 'create' && editor.createTab === 'favorite' && !selectedFavorite)}
                  className="min-h-[44px] px-5 bg-[#15803d] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      {/* Panel Bawah Import AI */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-ai-panel-title"
          onClick={closeImportPanel}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-2xl bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe max-h-[92dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-neutral-950 dark:border-neutral-200 pb-3">
              <h2
                id="import-ai-panel-title"
                className="text-lg font-black text-neutral-950 dark:text-neutral-50 truncate"
              >
                Import AI
              </h2>
              <button
                type="button"
                onClick={closeImportPanel}
                aria-label="Tutup"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-300 dark:border-neutral-700 text-neutral-950 dark:text-neutral-100"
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
          className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          onClick={() => setConfirmDialog(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-sm bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe flex flex-col gap-4"
          >
            <h2
              id="confirm-dialog-title"
              className="text-lg font-black text-neutral-950 dark:text-neutral-50 border-b-2 border-neutral-950 dark:border-neutral-200 pb-2"
            >
              {confirmDialog.title}
            </h2>
            <p className="text-sm text-neutral-800 dark:text-neutral-200 leading-relaxed">
              {confirmDialog.message}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="min-h-[44px] px-4 border border-neutral-400 dark:border-neutral-600 text-sm font-bold text-neutral-900 dark:text-neutral-100"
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
                className={`min-h-[44px] px-5 text-sm font-bold ${
                  confirmDialog.danger
                    ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                    : 'bg-[#15803d] hover:bg-[#166534] text-white'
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
