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
import { buildPrompt, localDate, parseCode, total, warnings } from '../lib';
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
  if (
    !name ||
    groupClean.length > 80 ||
    !(grams > 0) ||
    [kcal, p, c, f].some((x) => !Number.isFinite(x) || x < 0)
  ) {
    return null;
  }
  return { name, grams, kcal, p, c, f, ...(groupClean ? { group: groupClean } : {}) };
}

export function defaultMealForHour(hour: number): Meal {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 21) return 'dinner';
  return 'snack';
}

export function ImportView({
  defaultDate,
  sharedImport,
  onManualCopy,
  onSavedNavigate,
  embedded = false,
}: ImportViewProps) {
  const [promptDate, setPromptDate] = useState(defaultDate || localDate());
  const [promptMeal, setPromptMeal] = useState<Meal>(() =>
    defaultMealForHour(new Date().getHours())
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
      return;
    }

    setParseErrors([]);
    setRepaired(res.repaired);
    setOriginal(res.data);
    setEditDate(res.data.date);
    setEditMeal(res.data.meal);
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
    <div className={embedded ? 'flex flex-col gap-4' : 'grid grid-cols-1 md:grid-cols-12 gap-6 items-start'}>
      {/* Kolom Kiri: Salin Prompt + Kotak Tempel */}
      <section className={embedded ? 'flex flex-col gap-4' : 'md:col-span-5 flex flex-col gap-4'}>
        <div
          className={
            embedded
              ? 'flex flex-col gap-4'
              : 'border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-4'
          }
        >
          {embedded ? (
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Salin prompt ke aplikasi AI pilihan Anda, lalu tempel balasan JSON di bawah ini. Tidak ada data yang dikirim ke server.
            </p>
          ) : (
            <div className="border-b-4 border-neutral-950 dark:border-neutral-200 pb-3">
              <h1 className="text-2xl font-black tracking-tight text-neutral-950 dark:text-neutral-50 leading-none">
                Import AI
              </h1>
              <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-1.5">
                Salin prompt ke aplikasi AI pilihan Anda, lalu tempel balasan JSON di bawah ini. Tidak ada data yang dikirim ke server.
              </p>
            </div>
          )}

          {fromShare && (
            <div
              className="border-2 border-[#15803d] dark:border-[#22c55e] bg-neutral-50 dark:bg-[#0d110f] px-3 py-2 text-xs font-bold text-neutral-950 dark:text-neutral-100"
              role="status"
            >
              Teks diterima dari menu berbagi. Periksa pratinjau di bawah lalu simpan secara manual.
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="prompt-date"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Tanggal
              </label>
              <input
                id="prompt-date"
                type="date"
                value={promptDate}
                onChange={(e) => e.target.value && setPromptDate(e.target.value)}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
              />
            </div>
            <div>
              <label
                htmlFor="prompt-meal"
                className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Waktu makan
              </label>
              <select
                id="prompt-meal"
                value={promptMeal}
                onChange={(e) => setPromptMeal(e.target.value as Meal)}
                className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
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
            <div className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
              Pilih aplikasi AI
            </div>
            <div
              className="grid grid-cols-3 border border-neutral-950 dark:border-neutral-300"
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
                    className={`min-h-[44px] px-2 text-xs font-bold whitespace-nowrap ${
                      active
                        ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950'
                        : 'text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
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
              className="w-full min-h-[48px] bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              <ExternalLink className="w-4 h-4" />
              Salin & buka AI
            </button>

            <div className={`grid gap-2 ${canShare ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="w-full min-h-[44px] border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#0d110f] hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-950 dark:text-neutral-100 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {copiedFlag === 'prompt' ? (
                  <>
                    <Check className="w-4 h-4 text-[#15803d] dark:text-[#22c55e]" />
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
                  className="w-full min-h-[44px] border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#0d110f] hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-950 dark:text-neutral-100 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" />
                  Bagikan ke AI
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-neutral-300 dark:border-neutral-700 pt-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="import-raw"
                className="text-xs font-bold text-neutral-700 dark:text-neutral-300"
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
                  }}
                  className="min-h-[44px] px-2 text-xs font-bold text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-100 flex items-center gap-1"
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
              className="w-full border border-neutral-950 dark:border-neutral-400 bg-neutral-50 dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 p-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#15803d]"
            />
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Draf otomatis tersimpan di perangkat ini.
            </p>

            <button
              type="button"
              onClick={handleParse}
              disabled={!rawText.trim()}
              className="w-full min-h-[48px] bg-[#15803d] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 mt-1"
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
            className="border-2 border-[#15803d] dark:border-[#22c55e] bg-white dark:bg-[#151b18] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            role="status"
          >
            <div>
              <div className="font-black text-base text-neutral-950 dark:text-neutral-50">
                Berhasil disimpan
              </div>
              <p className="text-sm text-neutral-700 dark:text-neutral-300 tabular-nums">
                {savedInfo.count} item ditambahkan ke tanggal {savedInfo.date}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSavedNavigate(savedInfo.date)}
              className="min-h-[44px] px-4 bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold whitespace-nowrap shrink-0"
            >
              Lihat Hari Ini
            </button>
          </div>
        )}

        {parseErrors.length > 0 && (
          <div
            className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-3"
            role="alert"
          >
            <div className="flex items-center gap-2 border-b-2 border-neutral-950 dark:border-neutral-200 pb-2">
              <AlertTriangle className="w-5 h-5 shrink-0 text-neutral-950 dark:text-neutral-100" />
              <h2 className="text-base font-black text-neutral-950 dark:text-neutral-50">
                Kode belum dapat dibaca ({parseErrors.length} kesalahan)
              </h2>
            </div>
            <ul className="list-disc pl-5 text-sm text-neutral-900 dark:text-neutral-100 space-y-1">
              {parseErrors.map((err, i) => (
                <li key={`${err}-${i}`}>{err}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={handleCopyFix}
              className="self-start min-h-[44px] px-4 border-2 border-neutral-950 dark:border-neutral-200 text-sm font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-2"
            >
              {copiedFlag === 'fix' ? (
                <>
                  <Check className="w-4 h-4 text-[#15803d] dark:text-[#22c55e]" />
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
          <div className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b18] p-8 text-center">
            <h2 className="text-base font-black text-neutral-950 dark:text-neutral-100">
              Pratinjau Impor
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1 max-w-sm mx-auto">
              Tempel balasan JSON dari AI lalu tekan “Baca kode” untuk memeriksa angka gizi sebelum disimpan.
            </p>
          </div>
        )}

        {original && (
          <div className="border-2 border-neutral-950 dark:border-neutral-200 bg-white dark:bg-[#151b18] p-4 flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-2 border-b-4 border-neutral-950 dark:border-neutral-200 pb-2">
              <h2 className="text-xl font-black text-neutral-950 dark:text-neutral-50">
                Pratinjau Data
              </h2>
              <span className="text-sm font-bold tabular-nums text-[#15803d] dark:text-[#22c55e]">
                {fmtKcal(selectedSummary.macros.kcal)} kkal
              </span>
            </div>

            {repaired && (
              <div className="border border-neutral-950 dark:border-neutral-400 bg-neutral-50 dark:bg-[#0d110f] px-3 py-2 text-xs font-medium text-neutral-800 dark:text-neutral-200">
                Format JSON dirapikan otomatis (tanda kutip lengkung atau koma berlebih).
              </div>
            )}

            {(duplicate || confirmDupPrompt) && (
              <div
                className="border-2 border-neutral-950 dark:border-neutral-200 bg-neutral-100 dark:bg-[#0d110f] p-3 flex flex-col gap-2"
                role="alert"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-neutral-950 dark:text-neutral-100" />
                  <div className="text-sm text-neutral-950 dark:text-neutral-100">
                    <span className="font-black">Duplikat terdeteksi.</span> Kode JSON ini sudah pernah disimpan dan catatannya masih ada. Pastikan Anda memang ingin menyimpannya sekali lagi.
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-import-date"
                  className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                >
                  Simpan ke tanggal
                </label>
                <input
                  id="edit-import-date"
                  type="date"
                  value={editDate}
                  onChange={(e) => e.target.value && setEditDate(e.target.value)}
                  className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-import-meal"
                  className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1"
                >
                  Waktu makan
                </label>
                <select
                  id="edit-import-meal"
                  value={editMeal}
                  onChange={(e) => setEditMeal(e.target.value as Meal)}
                  className="w-full min-h-[44px] border border-neutral-950 dark:border-neutral-400 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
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
              <p className="text-xs text-neutral-700 dark:text-neutral-300 border-t border-b border-neutral-300 dark:border-neutral-700 py-2">
                <span className="font-bold">Catatan AI:</span> {editNote}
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
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 text-neutral-950 dark:text-neutral-100"
                        >
                          {row.checked ? (
                            <CheckSquare className="w-6 h-6 text-[#15803d] dark:text-[#22c55e]" />
                          ) : (
                            <Square className="w-6 h-6 text-neutral-400" />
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
                            className="w-full min-h-[44px] border border-neutral-400 dark:border-neutral-600 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                          />
                          <input
                            aria-label={`Grup untuk item ${idx + 1} (opsional)`}
                            type="text"
                            value={row.group}
                            maxLength={80}
                            onChange={(e) => updateItem(idx, { group: e.target.value })}
                            placeholder="Grup hidangan (opsional)"
                            className="w-full min-h-[40px] border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0d110f] text-neutral-800 dark:text-neutral-200 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-2 pl-0 sm:pl-13">
                        {[
                          { key: 'grams', label: 'Gram' },
                          { key: 'kcal', label: 'Kkal' },
                          { key: 'p', label: 'P (g)' },
                          { key: 'c', label: 'K (g)' },
                          { key: 'f', label: 'L (g)' },
                        ].map((field) => (
                          <div key={field.key}>
                            <label
                              htmlFor={`item-${field.key}-${idx}`}
                              className="block text-xs text-neutral-600 dark:text-neutral-400 mb-0.5"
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
                              className="w-full min-h-[44px] border border-neutral-400 dark:border-neutral-600 bg-white dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 px-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                            />
                          </div>
                        ))}
                      </div>

                      {itemWarnings.length > 0 && (
                        <div className="sm:pl-13 flex flex-col gap-1">
                          {itemWarnings.map((w) => (
                            <div
                              key={w}
                              className="flex items-center gap-1.5 text-xs font-bold text-neutral-950 dark:text-neutral-100 bg-neutral-100 dark:bg-[#0d110f] border border-neutral-400 dark:border-neutral-600 px-2.5 py-1.5"
                            >
                              <AlertTriangle className="w-4 h-4 shrink-0" />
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
                      className="border-t-2 border-b border-neutral-950 dark:border-neutral-300 px-1"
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
                    className="border-2 border-neutral-950 dark:border-neutral-200 bg-neutral-50/40 dark:bg-[#111613]"
                  >
                    <div className="flex items-center justify-between gap-2 px-2 py-1.5 border-b-2 border-neutral-950 dark:border-neutral-200 bg-neutral-100 dark:bg-[#1a221e]">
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
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
                        >
                          {allChecked ? (
                            <CheckSquare className="w-5 h-5 text-[#15803d] dark:text-[#22c55e]" />
                          ) : (
                            <Square className="w-5 h-5 text-neutral-400" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="text-sm font-black text-neutral-950 dark:text-neutral-50 truncate">
                            {sec.name}
                          </div>
                          <div className="text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
                            {checkedIndices.length}/{sec.indices.length} dipilih · {fmtGram(grpGrams)} g · P{fmtGram(grpTotals.p)} K{fmtGram(grpTotals.c)} L{fmtGram(grpTotals.f)}
                          </div>
                        </div>
                      </div>
                      <span className="text-sm font-black tabular-nums text-[#15803d] dark:text-[#22c55e] shrink-0 pr-2">
                        {fmtKcal(grpTotals.kcal)} kkal
                      </span>
                    </div>
                    <div className="divide-y divide-neutral-300 dark:divide-neutral-700 px-3">
                      {sec.indices.map((i) => renderRow(i))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">
              <span className="text-neutral-600 dark:text-neutral-400">
                {selectedSummary.count} item dipilih
              </span>
              <span className="font-bold text-neutral-950 dark:text-neutral-100">
                {fmtKcal(selectedSummary.macros.kcal)} kkal · P{' '}
                {fmtGram(selectedSummary.macros.p)} g · K{' '}
                {fmtGram(selectedSummary.macros.c)} g · L{' '}
                {fmtGram(selectedSummary.macros.f)} g
              </span>
            </div>

            {saveError && (
              <p className="text-sm font-bold text-red-700 dark:text-red-400" role="alert">
                {saveError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2 justify-end">
              {duplicate || confirmDupPrompt ? (
                <button
                  type="button"
                  disabled={saving || checkingDup || selectedSummary.count === 0}
                  onClick={() => executeSave(true)}
                  className="w-full sm:w-auto min-h-[48px] px-6 bg-neutral-950 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-950 text-sm font-bold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan lagi'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving || checkingDup || selectedSummary.count === 0}
                  onClick={() => executeSave(false)}
                  className="w-full sm:w-auto min-h-[48px] px-6 bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold disabled:opacity-50"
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
