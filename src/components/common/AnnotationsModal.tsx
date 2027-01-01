import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bookmark, ExternalLink, Highlighter, Pencil, Save, Trash2, X } from 'lucide-react';
import { db } from '../../db';
import type { AnnotationTargetType, HighlightColor } from '../../types/annotations';
import { nowUtcIso } from '../../utils/date';
import { stripAllHtml } from '../../utils/sanitize';

interface AnnotationsModalProps {
  isOpen: boolean;
  initialTab?: 'bookmarks' | 'highlights';
  onClose: () => void;
  onNavigateQuran: (surahNumber: number | undefined, pageNumber: number) => void;
  onNavigateBook: (bookId: string, pageNumber: number) => void;
}

const COLOR_DOT: Record<HighlightColor, string> = {
  yellow: 'bg-yellow-400',
  green: 'bg-emerald-500',
  blue: 'bg-sky-500',
  pink: 'bg-pink-500',
};

function toUtcMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function parseSurahNumber(targetId: string): number | undefined {
  const raw = targetId.split(':')[0];
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 114 ? parsed : undefined;
}

function parseBookId(targetId: string, recordId: string): string | null {
  if (targetId.includes(':')) {
    const id = targetId.split(':')[0];
    if (id) return id;
  }
  if (recordId.startsWith('book:')) {
    const id = recordId.split(':')[1];
    if (id) return id;
  }
  if (recordId.startsWith('hl:book:')) {
    const id = recordId.split(':')[2];
    if (id) return id;
  }
  return null;
}

export function AnnotationsModal({
  isOpen,
  initialTab = 'bookmarks',
  onClose,
  onNavigateQuran,
  onNavigateBook,
}: AnnotationsModalProps) {
  const [activeTab, setActiveTab] = useState<'bookmarks' | 'highlights'>(initialTab);
  const [filterType, setFilterType] = useState<'all' | AnnotationTargetType>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setEditingNoteId(null);
      setNoteDraft('');
    }
  }, [isOpen, initialTab]);

  const rawBookmarks = useLiveQuery(() => db.bookmarks.toArray(), []);
  const rawHighlights = useLiveQuery(() => db.highlights.toArray(), []);

  const filteredBookmarks = useMemo(
    () =>
      (rawBookmarks ?? [])
        .filter((b) => b.is_deleted === 0)
        .filter((b) => filterType === 'all' || b.target_type === filterType)
        .sort((a, b) => toUtcMs(b.updated_at) - toUtcMs(a.updated_at)),
    [rawBookmarks, filterType],
  );

  const filteredHighlights = useMemo(
    () =>
      (rawHighlights ?? [])
        .filter((h) => h.is_deleted === 0)
        .filter((h) => filterType === 'all' || h.target_type === filterType)
        .sort((a, b) => toUtcMs(b.updated_at) - toUtcMs(a.updated_at)),
    [rawHighlights, filterType],
  );

  if (!isOpen) return null;

  const softDeleteBookmark = async (id: string) => {
    const now = nowUtcIso();
    await db.bookmarks.update(id, {
      is_deleted: 1,
      deleted_at: now,
      updated_at: now,
    });
  };

  const softDeleteHighlight = async (id: string) => {
    const now = nowUtcIso();
    await db.highlights.update(id, {
      is_deleted: 1,
      deleted_at: now,
      updated_at: now,
    });
    if (editingNoteId === id) {
      setEditingNoteId(null);
      setNoteDraft('');
    }
  };

  const saveHighlightNote = async (id: string) => {
    const cleanNote = stripAllHtml(noteDraft);
    await db.highlights.update(id, {
      note: cleanNote || undefined,
      updated_at: nowUtcIso(),
    });
    setEditingNoteId(null);
    setNoteDraft('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4">
      <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-base font-bold text-slate-900">Bookmark &amp; Highlight</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup daftar anotasi"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2 border-b border-slate-100 p-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('bookmarks')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${activeTab === 'bookmarks'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700'
                }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              Bookmark ({filteredBookmarks.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('highlights')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${activeTab === 'highlights'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700'
                }`}
            >
              <Highlighter className="h-3.5 w-3.5" />
              Highlight ({filteredHighlights.length})
            </button>
          </div>

          <div className="flex gap-1.5">
            {(['all', 'quran', 'book'] as const).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => setFilterType(scope)}
                className={`rounded-full px-3 py-1 text-[11px] font-medium ${filterType === scope
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600'
                  }`}
              >
                {scope === 'all' ? 'Semua' : scope === 'quran' ? "Al-Qur'an" : 'Kitab'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {activeTab === 'bookmarks' &&
            filteredBookmarks.map((bm) => (
              <div key={bm.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-800">
                      {bm.target_type === 'quran' ? 'Mushaf' : 'Kitab'}
                    </span>
                    <h3 className="mt-1 truncate text-sm font-bold text-slate-900">
                      {stripAllHtml(bm.label || bm.target_id)}
                    </h3>
                    <p className="truncate text-xs text-slate-600">Hal {bm.page_number}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void softDeleteBookmark(bm.id)}
                    aria-label="Hapus bookmark"
                    className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (bm.target_type === 'quran') {
                      onNavigateQuran(parseSurahNumber(bm.target_id), bm.page_number);
                    } else {
                      const bookId = parseBookId(bm.target_id, bm.id);
                      if (bookId) onNavigateBook(bookId, bm.page_number);
                    }
                    onClose();
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Buka Halaman {bm.page_number}
                </button>
              </div>
            ))}

          {activeTab === 'bookmarks' && filteredBookmarks.length === 0 && (
            <p className="py-10 text-center text-xs text-slate-500">Belum ada bookmark tersimpan.</p>
          )}

          {activeTab === 'highlights' &&
            filteredHighlights.map((hl) => (
              <div
                key={hl.id}
                className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-2.5 w-2.5 rounded-full ${COLOR_DOT[hl.color]}`} />
                      <span className="text-[11px] font-semibold uppercase text-slate-600">
                        {hl.target_type === 'quran' ? 'Mushaf' : 'Kitab'} · {hl.target_id}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-800">{stripAllHtml(hl.quote_text)}</p>
                    {hl.note && editingNoteId !== hl.id && (
                      <p className="mt-1.5 rounded-lg bg-white p-2 text-[11px] italic text-slate-600">
                        Catatan: {stripAllHtml(hl.note)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(hl.id);
                        setNoteDraft(hl.note ?? '');
                      }}
                      aria-label="Edit catatan highlight"
                      className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void softDeleteHighlight(hl.id)}
                      aria-label="Hapus highlight"
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {editingNoteId === hl.id && (
                  <div className="flex gap-1.5">
                    <input
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Tambah catatan pribadi..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void saveHighlightNote(hl.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Simpan
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (hl.target_type === 'quran') {
                      onNavigateQuran(parseSurahNumber(hl.target_id), hl.page_number);
                    } else {
                      const bookId = parseBookId(hl.target_id, hl.id);
                      if (bookId) onNavigateBook(bookId, hl.page_number);
                    }
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Buka Halaman {hl.page_number}
                </button>
              </div>
            ))}

          {activeTab === 'highlights' && filteredHighlights.length === 0 && (
            <p className="py-10 text-center text-xs text-slate-500">Belum ada highlight tersimpan.</p>
          )}
        </div>
      </div>
    </div>
  );
}