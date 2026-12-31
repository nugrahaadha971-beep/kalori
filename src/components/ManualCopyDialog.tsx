import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ManualCopyDialogProps {
  title: string;
  text: string;
  onClose: () => void;
}

export function ManualCopyDialog({ title, text, onClose }: ManualCopyDialogProps) {
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [text]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-copy-title"
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-lg bg-white dark:bg-[#151b18] border-t-4 border-neutral-950 dark:border-neutral-200 md:border-2 p-5 pb-safe max-h-[85dvh] flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b-2 border-neutral-950 dark:border-neutral-200 pb-3">
          <h2 id="manual-copy-title" className="text-lg font-extrabold tracking-tight text-neutral-950 dark:text-neutral-100">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-neutral-700 dark:text-neutral-300">
          Clipboard tidak dapat diakses otomatis. Pilih lalu salin teks di bawah ini secara manual.
        </p>

        <textarea
          ref={areaRef}
          readOnly
          value={text}
          rows={9}
          className="w-full border border-neutral-900 dark:border-neutral-500 bg-neutral-50 dark:bg-[#0d110f] text-neutral-950 dark:text-neutral-100 p-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#15803d]"
        />

        <div className="flex gap-2 justify-end pt-1">
          <button
            type="button"
            onClick={() => {
              areaRef.current?.focus();
              areaRef.current?.select();
            }}
            className="min-h-[44px] px-4 border border-neutral-950 dark:border-neutral-200 text-sm font-bold text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Pilih Semua
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
