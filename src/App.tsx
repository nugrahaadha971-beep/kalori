import { useEffect, useRef, useState } from 'react';
import { BarChart3, Bell, Moon, Smartphone, Sun, Utensils, WifiOff } from 'lucide-react';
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
    <div className="min-h-dvh pk-app-bg flex flex-col">
      <header className="sticky top-0 z-30 h-16 pk-header px-4 md:px-6">
        <div className="max-w-5xl mx-auto h-full flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleOpenDate(localDate())}
            className="min-h-[44px] flex items-center gap-2 text-lg font-extrabold tracking-tight pk-text whitespace-nowrap shrink-0"
          >
            <span>Pencatat Kalori</span>
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.65)]"
            />
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-[44px] px-3 pk-btn-primary text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-[0_0_20px_rgba(16,185,129,0.25)]"
              >
                <Smartphone className="w-4 h-4" />
                <span className="hidden sm:inline">Pasang</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl pk-btn-ghost transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled
              title="Belum tersedia"
              aria-label="Notifikasi (belum tersedia)"
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl pk-surface-alt pk-text-muted opacity-80 cursor-not-allowed"
            >
              <Bell className="w-4 h-4" />
              <span
                aria-hidden="true"
                className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400"
              />
            </button>
            <div
              role="img"
              title="Belum tersedia"
              aria-label="Avatar pengguna PK (belum tersedia)"
              className="w-10 h-10 rounded-full pk-badge-emerald flex items-center justify-center text-xs font-extrabold tracking-tight select-none shrink-0"
            >
              PK
            </div>
          </div>
        </div>
      </header>

      {!isOnline && (
        <div
          className="bg-amber-100 text-amber-950 border-b border-amber-300 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-400/25 px-4 py-2 text-xs font-semibold"
          role="status"
        >
          <div className="max-w-5xl mx-auto flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Mode offline aktif — seluruh data tetap tersedia di perangkat ini.</span>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 pt-4 pb-28">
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
        className="fixed bottom-0 left-0 right-0 z-30 pk-nav pb-safe"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-2 h-16 px-4 md:px-6">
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
                className={`relative min-h-[44px] h-full flex flex-col items-center justify-center gap-1 text-xs font-bold whitespace-nowrap transition-colors ${
                  active ? 'pk-accent-text' : 'text-slate-600 dark:text-slate-400 hover:opacity-90'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-14 h-[3px] rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] shadow-[0_0_20px_rgba(16,185,129,0.55)]"
                  />
                )}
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
