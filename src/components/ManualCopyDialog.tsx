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
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-copy-title"
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-lg pk-modal rounded-t-3xl md:rounded-2xl p-5 pb-safe max-h-[85dvh] flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b pk-divider pb-3">
          <h2 id="manual-copy-title" className="text-lg font-extrabold tracking-tight pk-text">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center pk-btn-ghost"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm pk-text-secondary">
          Clipboard tidak dapat diakses otomatis. Pilih lalu salin teks di bawah ini secara manual.
        </p>

        <textarea
          ref={areaRef}
          readOnly
          value={text}
          rows={9}
          className="w-full rounded-xl pk-input p-3 text-sm font-mono focus:outline-none"
        />

        <div className="flex gap-2 justify-end pt-1">
          <button
            type="button"
            onClick={() => {
              areaRef.current?.focus();
              areaRef.current?.select();
            }}
            className="min-h-[44px] px-4 rounded-xl pk-btn-ghost text-sm font-bold"
          >
            Pilih Semua
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-xl pk-btn-primary text-sm font-bold"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
