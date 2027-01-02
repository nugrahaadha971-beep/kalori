import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ClipboardCopy,
  ExternalLink,
  FileCode2,
  Share2,
  Square,
  Trash2,
} from 'lucide-react';
import { WATER_MAX_ML, buildPrompt, localDate, parseCode, total, warnings } from '../lib';
import { isDuplicate, saveImport } from '../repo';
import type { Item, Meal, Payload } from '../types';
import {
  MEAL_LABELS,
  MEAL_ORDER,
  buildFixMessage,
  copyToClipboard,
  fmtGram,
  fmtKcal,
} from '../ui';

const DRAFT_KEY = 'pk-import-draft';
const AI_PROVIDER_KEY = 'pk-ai-provider';

type AIProviderId = 'gemini' | 'chatgpt' | 'claude';

const AI_PROVIDERS: { id: AIProviderId; label: string; url: string }[] = [
  { id: 'gemini', label: 'Gemini', url: 'https://gemini.google.com/app' },
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
  { id: 'claude', label: 'Claude', url: 'https://claude.ai/new' },
];

interface ImportViewProps {
  defaultDate: string;
  defaultMeal?: Meal;
  preferDefaults?: boolean;
  onMealChange?: (meal: Meal) => void;
  sharedImport: { text: string; seq: number } | null;
  onManualCopy: (title: string, text: string) => void;
  onSavedNavigate: (date: string, meal?: Meal, count?: number) => void;
  embedded?: boolean;
}

interface EditableItem {
  checked: boolean;
  name: string;
  group: string;
  grams: string;
  kcal: string;
  p: string;
  c: string;
  f: string;
  ml: string;
}

function toNum(v: string): number {
  const trimmed = v.trim().replace(',', '.');
  if (trimmed === '') return NaN;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : NaN;
}

function toItem(e: EditableItem): Item | null {
  const name = e.name.trim();
  const groupClean = e.group.trim();
  const grams = toNum(e.grams);
  const kcal = toNum(e.kcal);
  const p = toNum(e.p);
  const c = toNum(e.c);
  const f = toNum(e.f);
  const mlRaw = e.ml.trim();
  const mlVal = mlRaw === '' ? undefined : toNum(mlRaw);
  if (
    !name ||
    groupClean.length > 80 ||
    !(grams > 0) ||
    [kcal, p, c, f].some((x) => !Number.isFinite(x) || x < 0) ||
    (mlVal !== undefined && (!Number.isFinite(mlVal) || mlVal < 0 || mlVal > WATER_MAX_ML))
  ) {
    return null;
  }
  return {
    name,
    grams,
    kcal,
    p,
    c,
    f,
    ...(mlVal !== undefined && mlVal > 0 ? { ml: mlVal } : {}),
    ...(groupClean ? { group: groupClean } : {}),
  };
}

export function defaultMealForHour(hour: number): Meal {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 21) return 'dinner';
  return 'snack';
}

export function ImportView({
  defaultDate,
  defaultMeal,
  preferDefaults = false,
  onMealChange,
  sharedImport,
  onManualCopy,
  onSavedNavigate,
  embedded = false,
}: ImportViewProps) {
  const [promptDate, setPromptDate] = useState(defaultDate || localDate());
  const [promptMeal, setPromptMeal] = useState<Meal>(
    () => defaultMeal ?? defaultMealForHour(new Date().getHours())
  );
  const [aiProvider, setAiProvider] = useState<AIProviderId>(() => {
    try {
      const saved = localStorage.getItem(AI_PROVIDER_KEY);
      if (saved === 'gemini' || saved === 'chatgpt' || saved === 'claude') return saved;
    } catch {
      // ignore
    }
    return 'gemini';
  });
  const canShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const [rawText, setRawText] = useState(() => {
    if (sharedImport?.text) return sharedImport.text;
    try {
      return localStorage.getItem(DRAFT_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [copiedFlag, setCopiedFlag] = useState<'prompt' | 'fix' | null>(null);
  const [fromShare, setFromShare] = useState(false);

  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [repaired, setRepaired] = useState(false);
  const [original, setOriginal] = useState<Payload | null>(null);
  const [editDate, setEditDate] = useState(localDate());
  const [editMeal, setEditMeal] = useState<Meal>(() =>
    defaultMealForHour(new Date().getHours())
  );
  const [editNote, setEditNote] = useState('');
  const [editItems, setEditItems] = useState<EditableItem[]>([]);
  const [duplicate, setDuplicate] = useState(false);
  const [checkingDup, setCheckingDup] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedInfo, setSavedInfo] = useState<{ count: number; date: string } | null>(null);
  const [confirmDupPrompt, setConfirmDupPrompt] = useState(false);
  const [overrideNotice, setOverrideNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, rawText);
    } catch {
      // Abaikan jika penyimpanan dibatasi
    }
  }, [rawText]);

  useEffect(() => {
    try {
      localStorage.setItem(AI_PROVIDER_KEY, aiProvider);
    } catch {
      // Abaikan jika penyimpanan dibatasi
    }
  }, [aiProvider]);

  useEffect(() => {
    if (defaultDate) setPromptDate(defaultDate);
  }, [defaultDate]);

  useEffect(() => {
    if (defaultMeal) setPromptMeal(defaultMeal);
  }, [defaultMeal]);

  useEffect(() => {
    if (!copiedFlag) return;
    const t = window.setTimeout(() => setCopiedFlag(null), 2500);
    return () => window.clearTimeout(t);
  }, [copiedFlag]);

  const parseInputText = async (input: string) => {
    setSaveError(null);
    setSavedInfo(null);
    setConfirmDupPrompt(false);

    const res = parseCode(input);
    if (!res.ok) {
      setParseErrors(res.errors);
      setOriginal(null);
      setEditItems([]);
      setDuplicate(false);
      setRepaired(false);
      setOverrideNotice(null);
      return;
    }

    setParseErrors([]);
    setRepaired(res.repaired);
    setOriginal(res.data);
    if (preferDefaults) {
      const targetDate = promptDate || defaultDate || localDate();
      const targetMeal = promptMeal;
      const dateDiff = res.data.date !== targetDate;
      const mealDiff = res.data.meal !== targetMeal;
      setEditDate(targetDate);
      setEditMeal(targetMeal);
      if (dateDiff && mealDiff) {
        setOverrideNotice(
          `Kode dari AI berisi tanggal ${res.data.date} (${MEAL_LABELS[res.data.meal]}). Dipakai pilihan Anda: ${targetDate} (${MEAL_LABELS[targetMeal]}).`
        );
      } else if (dateDiff) {
        setOverrideNotice(
          `Kode dari AI berisi tanggal ${res.data.date}. Dipakai tanggal pilihan Anda: ${targetDate}.`
        );
      } else if (mealDiff) {
        setOverrideNotice(
          `Kode dari AI berisi waktu makan ${MEAL_LABELS[res.data.meal]}. Dipakai pilihan Anda: ${MEAL_LABELS[targetMeal]}.`
        );
      } else {
        setOverrideNotice(null);
      }
    } else {
      setEditDate(res.data.date);
      setEditMeal(res.data.meal);
      setOverrideNotice(null);
    }
    setEditNote(res.data.note ?? '');
    setEditItems(
      res.data.items.map((i) => ({
        checked: true,
        name: i.name,
        group: i.group ?? '',
        grams: String(i.grams),
        kcal: String(i.kcal),
        p: String(i.p),
        c: String(i.c),
        f: String(i.f),
        ml: typeof i.ml === 'number' && i.ml > 0 ? String(i.ml) : '',
      }))
    );

    setCheckingDup(true);
    try {
      setDuplicate(await isDuplicate(res.data));
    } catch {
      setDuplicate(false);
    } finally {
      setCheckingDup(false);
    }
  };

  useEffect(() => {
    if (!sharedImport) return;
    setRawText(sharedImport.text);
    setFromShare(true);
    void parseInputText(sharedImport.text);
  }, [sharedImport?.seq]);

  const handleCopyPrompt = async () => {
    const prompt = buildPrompt(promptDate, promptMeal);
    const ok = await copyToClipboard(prompt);
    if (ok) {
      setCopiedFlag('prompt');
    } else {
      onManualCopy('Salin Prompt AI', prompt);
    }
  };

  const handleCopyAndOpenAI = () => {
    const prompt = buildPrompt(promptDate, promptMeal);
    const target = AI_PROVIDERS.find((p) => p.id === aiProvider) ?? AI_PROVIDERS[0];
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(prompt)
          .then(() => setCopiedFlag('prompt'))
          .catch(() => onManualCopy('Salin Prompt AI', prompt));
      } else {
        onManualCopy('Salin Prompt AI', prompt);
      }
    } catch {
      onManualCopy('Salin Prompt AI', prompt);
    }
    window.open(target.url, '_blank', 'noopener');
  };

  const handleSharePrompt = async () => {
    if (!canShare) return;
    const prompt = buildPrompt(promptDate, promptMeal);
    try {
      await navigator.share({ text: prompt });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') return;
      onManualCopy('Salin Prompt AI', prompt);
    }
  };

  const handleCopyFix = async () => {
    const msg = buildFixMessage(parseErrors);
    const ok = await copyToClipboard(msg);
    if (ok) {
      setCopiedFlag('fix');
    } else {
      onManualCopy('Salin Pesan Perbaikan', msg);
    }
  };

  const handleParse = async () => {
    setFromShare(false);
    await parseInputText(rawText);
  };

  const updateItem = (idx: number, patch: Partial<EditableItem>) => {
    setEditItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const toggleGroupChecked = (indices: number[], nextChecked: boolean) => {
    const idxSet = new Set(indices);
    setEditItems((prev) =>
      prev.map((item, i) => (idxSet.has(i) ? { ...item, checked: nextChecked } : item))
    );
  };

  const previewSections = useMemo(() => {
    type Section =
      | { kind: 'single'; idx: number }
      | { kind: 'group'; key: string; name: string; indices: number[] };
    const sections: Section[] = [];
    const groupPos = new Map<string, number>();

    editItems.forEach((row, idx) => {
      const clean = row.group.trim();
      if (clean) {
        const key = clean.toLowerCase().replace(/\s+/g, ' ');
        const pos = groupPos.get(key);
        if (pos !== undefined) {
          const sec = sections[pos];
          if (sec.kind === 'group') sec.indices.push(idx);
        } else {
          groupPos.set(key, sections.length);
          sections.push({ kind: 'group', key, name: clean, indices: [idx] });
        }
      } else {
        sections.push({ kind: 'single', idx });
      }
    });
    return sections;
  }, [editItems]);

  const selectedSummary = useMemo(() => {
    const validItems = editItems
      .filter((e) => e.checked)
      .map(toItem)
      .filter((x): x is Item => x !== null);
    return {
      count: editItems.filter((e) => e.checked).length,
      validCount: validItems.length,
      macros: total(validItems),
      ml: validItems.reduce((sum, it) => sum + (it.ml && it.ml > 0 ? it.ml : 0), 0),
    };
  }, [editItems]);

  const executeSave = async (forceDuplicate: boolean) => {
    if (!original || saving) return;
    setSaveError(null);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(editDate)) {
      setSaveError('Tanggal tidak valid.');
      return;
    }

    const checkedRows = editItems.filter((e) => e.checked);
    if (checkedRows.length === 0) {
      setSaveError('Pilih minimal satu item untuk disimpan.');
      return;
    }

    const parsedItems: Item[] = [];
    for (let i = 0; i < checkedRows.length; i++) {
      const parsed = toItem(checkedRows[i]);
      if (!parsed) {
        setSaveError(
          `Item "${checkedRows[i].name || i + 1}" memiliki nama kosong atau angka tidak valid.`
        );
        return;
      }
      parsedItems.push(parsed);
    }

    const isDupNow = await isDuplicate(original);
    setDuplicate(isDupNow);
    if (isDupNow && !forceDuplicate) {
      setConfirmDupPrompt(true);
      return;
    }

    const edited: Payload = {
      v: 1,
      date: editDate,
      meal: editMeal,
      items: parsedItems,
      note: editNote ? editNote.slice(0, 200) : undefined,
    };

    setSaving(true);
    try {
      await saveImport(original, edited, rawText);
      const count = parsedItems.length;
      const targetDate = editDate;
      setSavedInfo({ count, date: targetDate });
      setOriginal(null);
      setEditItems([]);
      setDuplicate(false);
      setConfirmDupPrompt(false);
      setRepaired(false);
      setFromShare(false);
      setOverrideNotice(null);
      setRawText('');
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
      if (embedded) {
        onSavedNavigate(targetDate, editMeal, count);
        return;
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal menyimpan impor.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={embedded ? 'flex flex-col gap-4' : 'grid grid-cols-1 md:grid-cols-12 gap-5 items-start'}>
      {/* Kolom Kiri: Salin Prompt + Kotak Tempel */}
      <section className={embedded ? 'flex flex-col gap-4' : 'md:col-span-5 flex flex-col gap-4'}>
        <div
          className={
            embedded
              ? 'flex flex-col gap-4'
              : 'pk-card rounded-2xl p-4 flex flex-col gap-4'
          }
        >
          {embedded ? (
            <p className="text-xs pk-text-secondary">
              Salin prompt ke aplikasi AI pilihan Anda, lalu tempel balasan JSON di bawah ini. Tidak ada data yang dikirim ke server.
            </p>
          ) : (
            <div className="border-b pk-divider pb-3">
              <h1 className="text-xl font-extrabold tracking-tight pk-text leading-tight">
                Import AI
              </h1>
              <p className="text-sm pk-text-secondary mt-1.5">
                Salin prompt ke aplikasi AI pilihan Anda, lalu tempel balasan JSON di bawah ini. Tidak ada data yang dikirim ke server.
              </p>
            </div>
          )}

          {fromShare && (
            <div
              className="pk-badge-emerald rounded-xl px-3 py-2 text-xs font-semibold pk-text"
              role="status"
            >
              Teks diterima dari menu berbagi. Periksa pratinjau di bawah lalu simpan secara manual.
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="prompt-date"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Tanggal
              </label>
              <input
                id="prompt-date"
                type="date"
                value={promptDate}
                onChange={(e) => e.target.value && setPromptDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl pk-input px-2.5 text-sm tabular-nums focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="prompt-meal"
                className="block text-xs font-semibold pk-text-secondary mb-1"
              >
                Waktu makan
              </label>
              <select
                id="prompt-meal"
                value={promptMeal}
                onChange={(e) => {
                  const next = e.target.value as Meal;
                  setPromptMeal(next);
                  onMealChange?.(next);
                }}
                className="w-full min-h-[44px] rounded-xl pk-input px-2.5 text-sm focus:outline-none"
              >
                {MEAL_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {MEAL_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="text-xs font-semibold pk-text-secondary">
              Pilih aplikasi AI
            </div>
            <div
              className="grid grid-cols-3 gap-1.5 pk-surface-alt p-1 rounded-xl"
              role="group"
              aria-label="Pilih aplikasi AI"
            >
              {AI_PROVIDERS.map((p) => {
                const active = aiProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setAiProvider(p.id)}
                    aria-pressed={active}
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                      active
                        ? 'pk-btn-primary'
                        : 'pk-text-secondary hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleCopyAndOpenAI}
              className="w-full min-h-[48px] rounded-xl pk-btn-primary text-sm font-bold flex items-center justify-center gap-2"
            >
              <ExternalLink className="w-4 h-4" />
              Salin & buka AI
            </button>

            <div className={`grid gap-2 ${canShare ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="w-full min-h-[44px] rounded-xl pk-btn-ghost text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {copiedFlag === 'prompt' ? (
                  <>
                    <Check className="w-4 h-4 pk-accent-text" />
                    Prompt tersalin
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="w-4 h-4" />
                    Salin saja
                  </>
                )}
              </button>

              {canShare && (
                <button
                  type="button"
                  onClick={() => void handleSharePrompt()}
                  className="w-full min-h-[44px] rounded-xl pk-btn-ghost text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" />
                  Bagikan ke AI
                </button>
              )}
            </div>
          </div>

          <div className="border-t pk-divider pt-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="import-raw"
                className="text-xs font-semibold pk-text-secondary"
              >
                Tempel balasan AI (JSON)
              </label>
              {rawText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawText('');
                    setParseErrors([]);
                    setOriginal(null);
                    setEditItems([]);
                    setDuplicate(false);
                    setConfirmDupPrompt(false);
                    setOverrideNotice(null);
                  }}
                  className="min-h-[44px] px-2.5 rounded-xl text-xs font-bold pk-text-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Kosongkan
                </button>
              )}
            </div>

            <textarea
              id="import-raw"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={8}
              placeholder='Tempel seluruh balasan AI di sini (teks pembuka dan code fence boleh ikut)...'
              className="w-full rounded-xl pk-input p-3 text-sm font-mono focus:outline-none"
            />
            <p className="text-xs pk-text-muted">
              Draf otomatis tersimpan di perangkat ini.
            </p>

            <button
              type="button"
              onClick={handleParse}
              disabled={!rawText.trim()}
              className="w-full min-h-[48px] rounded-xl pk-btn-primary disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-2 mt-1"
            >
              <FileCode2 className="w-5 h-5" />
              Baca kode
            </button>
          </div>
        </div>
      </section>

      {/* Kolom Kanan: Error, Preview & Simpan */}
      <section className={embedded ? 'flex flex-col gap-4' : 'md:col-span-7 flex flex-col gap-4'}>
        {savedInfo && (
          <div
            className="pk-card rounded-2xl border border-emerald-500/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            role="status"
          >
            <div>
              <div className="font-extrabold text-base pk-text">
                Berhasil disimpan
              </div>
              <p className="text-sm pk-text-secondary tabular-nums">
                {savedInfo.count} item ditambahkan ke tanggal {savedInfo.date}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSavedNavigate(savedInfo.date)}
              className="min-h-[44px] px-4 rounded-xl pk-btn-primary text-sm font-bold whitespace-nowrap shrink-0"
            >
              Lihat Hari Ini
            </button>
          </div>
        )}

        {parseErrors.length > 0 && (
          <div
            className="pk-danger-box rounded-2xl p-4 flex flex-col gap-3"
            role="alert"
          >
            <div className="flex items-center gap-2 border-b border-red-500/25 pb-2">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-base font-extrabold">
                Kode belum dapat dibaca ({parseErrors.length} kesalahan)
              </h2>
            </div>
            <ul className="list-disc pl-5 text-sm space-y-1">
              {parseErrors.map((err, i) => (
                <li key={`${err}-${i}`}>{err}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={handleCopyFix}
              className="self-start min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold flex items-center gap-2"
            >
              {copiedFlag === 'fix' ? (
                <>
                  <Check className="w-4 h-4 pk-accent-text" />
                  Pesan perbaikan tersalin
                </>
              ) : (
                <>
                  <ClipboardCopy className="w-4 h-4" />
                  Salin pesan perbaikan
                </>
              )}
            </button>
          </div>
        )}

        {!original && parseErrors.length === 0 && !savedInfo && (
          <div className="pk-surface-alt rounded-2xl border border-dashed pk-divider p-8 text-center">
            <h2 className="text-base font-extrabold pk-text">
              Pratinjau Impor
            </h2>
            <p className="text-sm pk-text-muted mt-1 max-w-sm mx-auto">
              Tempel balasan JSON dari AI lalu tekan “Baca kode” untuk memeriksa angka gizi sebelum disimpan.
            </p>
          </div>
        )}

        {original && (
          <div className="pk-card rounded-2xl p-4 flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-2 border-b pk-divider pb-2.5">
              <h2 className="text-lg font-extrabold tracking-tight pk-text">
                Pratinjau Data
              </h2>
              <span className="text-sm font-extrabold tabular-nums pk-accent-text">
                {fmtKcal(selectedSummary.macros.kcal)} kkal
                {selectedSummary.ml > 0 ? ` · ${fmtKcal(selectedSummary.ml)} ml` : ''}
              </span>
            </div>

            {repaired && (
              <div className="pk-surface-alt rounded-xl px-3 py-2 text-xs font-medium pk-text-secondary">
                Format JSON dirapikan otomatis (tanda kutip lengkung atau koma berlebih).
              </div>
            )}

            {overrideNotice && (
              <div
                className="pk-surface-alt rounded-xl border border-amber-500/40 px-3 py-2 text-xs font-semibold pk-text flex items-start gap-2"
                role="status"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <span>{overrideNotice}</span>
              </div>
            )}

            {(duplicate || confirmDupPrompt) && (
              <div
                className="pk-surface-alt rounded-xl border border-amber-500/40 p-3 flex flex-col gap-2"
                role="alert"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-500" />
                  <div className="text-sm pk-text">
                    <span className="font-extrabold">Duplikat terdeteksi.</span> Kode JSON ini sudah pernah disimpan dan catatannya masih ada. Pastikan Anda memang ingin menyimpannya sekali lagi.
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-import-date"
                  className="block text-xs font-semibold pk-text-secondary mb-1"
                >
                  Simpan ke tanggal
                </label>
                <input
                  id="edit-import-date"
                  type="date"
                  value={editDate}
                  onChange={(e) => e.target.value && setEditDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-import-meal"
                  className="block text-xs font-semibold pk-text-secondary mb-1"
                >
                  Waktu makan
                </label>
                <select
                  id="edit-import-meal"
                  value={editMeal}
                  onChange={(e) => setEditMeal(e.target.value as Meal)}
                  className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm focus:outline-none"
                >
                  {MEAL_ORDER.map((m) => (
                    <option key={m} value={m}>
                      {MEAL_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {editNote && (
              <p className="text-xs pk-text-secondary border-t border-b pk-divider py-2">
                <span className="font-bold pk-text">Catatan AI:</span> {editNote}
              </p>
            )}

            <div className="flex flex-col gap-3">
              {previewSections.map((sec) => {
                const renderRow = (idx: number) => {
                  const row = editItems[idx];
                  const validItem = toItem(row);
                  const itemWarnings = validItem ? warnings(validItem) : [];
                  return (
                    <div
                      key={idx}
                      className={`py-3 flex flex-col gap-2.5 ${
                        row.checked ? '' : 'opacity-55'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => updateItem(idx, { checked: !row.checked })}
                          aria-label={
                            row.checked
                              ? `Batal pilih ${row.name}`
                              : `Pilih ${row.name}`
                          }
                          aria-pressed={row.checked}
                          className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0 hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          {row.checked ? (
                            <CheckSquare className="w-6 h-6 pk-accent-text" />
                          ) : (
                            <Square className="w-6 h-6 pk-text-muted" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                          <label htmlFor={`item-name-${idx}`} className="sr-only">
                            Nama item {idx + 1}
                          </label>
                          <input
                            id={`item-name-${idx}`}
                            type="text"
                            value={row.name}
                            maxLength={80}
                            onChange={(e) => updateItem(idx, { name: e.target.value })}
                            className="w-full min-h-[44px] rounded-xl pk-input px-3 text-sm font-bold focus:outline-none"
                          />
                          <input
                            aria-label={`Grup untuk item ${idx + 1} (opsional)`}
                            type="text"
                            value={row.group}
                            maxLength={80}
                            onChange={(e) => updateItem(idx, { group: e.target.value })}
                            placeholder="Grup hidangan (opsional)"
                            className="w-full min-h-[40px] rounded-xl pk-input px-3 text-xs focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-2 pl-0 sm:pl-13">
                        {[
                          { key: 'grams', label: 'Gram' },
                          { key: 'kcal', label: 'Kkal' },
                          { key: 'p', label: 'P (g)' },
                          { key: 'c', label: 'K (g)' },
                          { key: 'f', label: 'L (g)' },
                          { key: 'ml', label: 'Air (ml)' },
                        ].map((field) => (
                          <div key={field.key}>
                            <label
                              htmlFor={`item-${field.key}-${idx}`}
                              className="block text-xs pk-text-muted mb-0.5"
                            >
                              {field.label}
                            </label>
                            <input
                              id={`item-${field.key}-${idx}`}
                              type="text"
                              inputMode="decimal"
                              value={row[field.key as keyof EditableItem] as string}
                              onChange={(e) =>
                                updateItem(idx, {
                                  [field.key]: e.target.value,
                                } as Partial<EditableItem>)
                              }
                              className="w-full min-h-[44px] rounded-xl pk-input px-2 text-sm tabular-nums focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>

                      {itemWarnings.length > 0 && (
                        <div className="sm:pl-13 flex flex-col gap-1">
                          {itemWarnings.map((w) => (
                            <div
                              key={w}
                              className="flex items-center gap-1.5 text-xs font-semibold pk-text pk-surface-alt rounded-xl border border-amber-500/35 px-2.5 py-1.5"
                            >
                              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                              <span>{w}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                };

                if (sec.kind === 'single') {
                  return (
                    <div
                      key={`single-${sec.idx}`}
                      className="pk-surface-alt rounded-xl px-2"
                    >
                      {renderRow(sec.idx)}
                    </div>
                  );
                }

                const checkedIndices = sec.indices.filter((i) => editItems[i].checked);
                const allChecked = checkedIndices.length === sec.indices.length;
                const validChecked = checkedIndices
                  .map((i) => toItem(editItems[i]))
                  .filter((x): x is Item => x !== null);
                const grpTotals = total(validChecked);
                const grpGrams = validChecked.reduce((s, x) => s + x.grams, 0);

                return (
                  <div
                    key={`group-${sec.key}`}
                    className="pk-surface-alt rounded-xl overflow-hidden border pk-divider"
                  >
                    <div className="flex items-center justify-between gap-2 px-2 py-2 border-b pk-divider bg-emerald-500/10">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleGroupChecked(sec.indices, !allChecked)}
                          aria-label={
                            allChecked
                              ? `Batal pilih grup ${sec.name}`
                              : `Pilih semua grup ${sec.name}`
                          }
                          aria-pressed={allChecked}
                          className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0"
                        >
                          {allChecked ? (
                            <CheckSquare className="w-5 h-5 pk-accent-text" />
                          ) : (
                            <Square className="w-5 h-5 pk-text-muted" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold pk-text truncate">
                            {sec.name}
                          </div>
                          <div className="text-xs pk-text-muted tabular-nums">
                            {checkedIndices.length}/{sec.indices.length} dipilih · {fmtGram(grpGrams)} g · P{fmtGram(grpTotals.p)} K{fmtGram(grpTotals.c)} L{fmtGram(grpTotals.f)}
                          </div>
                        </div>
                      </div>
                      <span className="text-sm font-extrabold tabular-nums pk-accent-text shrink-0 pr-2">
                        {fmtKcal(grpTotals.kcal)} kkal
                      </span>
                    </div>
                    <div className="divide-y pk-divider px-3">
                      {sec.indices.map((i) => renderRow(i))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">
              <span className="pk-text-muted">
                {selectedSummary.count} item dipilih
              </span>
              <span className="font-bold pk-text">
                {fmtKcal(selectedSummary.macros.kcal)} kkal · P{' '}
                {fmtGram(selectedSummary.macros.p)} g · K{' '}
                {fmtGram(selectedSummary.macros.c)} g · L{' '}
                {fmtGram(selectedSummary.macros.f)} g
                {selectedSummary.ml > 0 ? ` · ${fmtKcal(selectedSummary.ml)} ml` : ''}
              </span>
            </div>

            {saveError && (
              <p className="text-sm font-bold pk-danger-text" role="alert">
                {saveError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2 justify-end">
              {duplicate || confirmDupPrompt ? (
                <button
                  type="button"
                  disabled={saving || checkingDup || selectedSummary.count === 0}
                  onClick={() => executeSave(true)}
                  className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-bold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan lagi'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving || checkingDup || selectedSummary.count === 0}
                  onClick={() => executeSave(false)}
                  className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl pk-btn-primary text-sm font-bold disabled:opacity-50"
                >
                  {checkingDup
                    ? 'Memeriksa...'
                    : saving
                    ? 'Menyimpan...'
                    : 'Simpan ke catatan'}
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
