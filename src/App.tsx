import { useEffect, useRef, useState } from 'react';
import { BarChart3, Moon, Smartphone, Sun, Utensils, WifiOff } from 'lucide-react';
import { localDate } from './lib';
import { TodayView } from './components/TodayView';
import { HistoryView } from './components/HistoryView';
import { ManualCopyDialog } from './components/ManualCopyDialog';
import { useBackClose } from './useBackStack';
import { useOnlineStatus, usePWAInstall } from './usePWAInstall';

type Tab = 'today' | 'history';

const THEME_KEY = 'pk-theme';
const IMPORT_DRAFT_KEY = 'pk-import-draft';

export default function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => localDate());
  const [manualCopy, setManualCopy] = useState<{ title: string; text: string } | null>(null);
  const [sharedImport, setSharedImport] = useState<{ text: string; seq: number } | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const lastKnownTodayRef = useRef<string>(localDate());
  const selectedDateRef = useRef<string>(selectedDate);
  selectedDateRef.current = selectedDate;

  useBackClose(manualCopy !== null, () => setManualCopy(null));

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const syncTodayIfNeeded = () => {
      if (document.visibilityState === 'hidden') return;
      const nowToday = localDate();
      if (nowToday !== lastKnownTodayRef.current) {
        const prevToday = lastKnownTodayRef.current;
        lastKnownTodayRef.current = nowToday;
        if (selectedDateRef.current === prevToday) {
          setSelectedDate(nowToday);
        }
      }
    };
    document.addEventListener('visibilitychange', syncTodayIfNeeded);
    window.addEventListener('focus', syncTodayIfNeeded);
    return () => {
      document.removeEventListener('visibilitychange', syncTodayIfNeeded);
      window.removeEventListener('focus', syncTodayIfNeeded);
    };
  }, []);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('title') && !params.has('text') && !params.has('url')) return;

    const title = (params.get('title') ?? '').trim();
    const text = (params.get('text') ?? '').trim();
    const url = (params.get('url') ?? '').trim();
    const combined = [text, url].filter(Boolean).join('\n') || title;

    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);

    if (combined) {
      try {
        localStorage.setItem(IMPORT_DRAFT_KEY, combined);
      } catch {
        // ignore
      }
      setSharedImport((prev) => ({ text: combined, seq: (prev?.seq ?? 0) + 1 }));
      setTab('today');
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const handleOpenDate = (date: string) => {
    setSelectedDate(date);
    setTab('today');
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-dvh bg-neutral-50 text-neutral-950 dark:bg-[#0d110f] dark:text-neutral-100 flex flex-col">
      <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#151b18] border-b-2 border-neutral-950 dark:border-neutral-200 px-4">
        <div className="max-w-5xl mx-auto h-full flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => handleOpenDate(localDate())}
            className="text-lg font-black tracking-tight text-neutral-950 dark:text-neutral-50 whitespace-nowrap shrink-0 min-h-[44px] flex items-center"
          >
            Pencatat Kalori
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-[44px] px-3 bg-[#15803d] hover:bg-[#166534] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Smartphone className="w-4 h-4" />
                Pasang
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-950 dark:border-neutral-300 text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {!isOnline && (
        <div
          className="bg-neutral-950 dark:bg-neutral-100 text-white dark:text-neutral-950 px-4 py-1.5 text-xs font-bold"
          role="status"
        >
          <div className="max-w-5xl mx-auto flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Mode offline aktif — seluruh data tetap tersedia di perangkat ini.</span>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 pt-5 pb-24">
        {tab === 'today' && (
          <TodayView
            selectedDate={selectedDate}
            onDateChange={setSelectedDate}
            onGoToSettings={() => {
              setTab('history');
              window.scrollTo({ top: 0 });
            }}
            sharedImport={sharedImport}
            onClearSharedImport={() => setSharedImport(null)}
            onManualCopy={(title, text) => setManualCopy({ title, text })}
          />
        )}

        {tab === 'history' && (
          <HistoryView
            theme={theme}
            onToggleTheme={toggleTheme}
            onOpenDate={handleOpenDate}
          />
        )}
      </main>

      <nav
        aria-label="Navigasi utama"
        className="fixed bottom-0 left-0 right-0 z-30 bg-white dark:bg-[#151b18] border-t-2 border-neutral-950 dark:border-neutral-200 pb-safe"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-2 h-16">
          {(
            [
              { id: 'today', label: 'Hari Ini', Icon: Utensils },
              { id: 'history', label: 'Riwayat', Icon: BarChart3 },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  window.scrollTo({ top: 0 });
                }}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 text-xs font-bold whitespace-nowrap transition-colors border-t-4 ${
                  active
                    ? 'border-[#15803d] dark:border-[#22c55e] text-[#15803d] dark:text-[#22c55e]'
                    : 'border-transparent text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-100'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {manualCopy && (
        <ManualCopyDialog
          title={manualCopy.title}
          text={manualCopy.text}
          onClose={() => setManualCopy(null)}
        />
      )}
    </div>
  );
}
