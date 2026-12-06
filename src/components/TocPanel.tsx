import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Edit3 } from 'lucide-react';
import type { ThemeTokens } from '../lib/theme';
import type { Chapter } from '../types/studio';

interface TocPanelProps {
  t: ThemeTokens;
  chapters: Chapter[];
  activeIdx: number;
  onGo: (chapterIdx: number, anchorId?: string) => void;
  onRenameChapter: (chapterId: string, title: string) => void;
  onRenameHeading: (chapterId: string, blockId: string, text: string) => void;
}

const ROW_H = 34;
const PAGER_H = 30;

/**
 * Table of contents that always fits its box: rows are paginated instead of
 * scrolled; subheadings open as a second level.
 */
export const TocPanel: React.FC<TocPanelProps> = ({
  t,
  chapters,
  activeIdx,
  onGo,
  onRenameChapter,
  onRenameHeading,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxH, setBoxH] = useState(0);
  const [openChapterId, setOpenChapterId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const openChapterIdx = chapters.findIndex((c) => c.id === openChapterId);
  const openChapter = openChapterIdx >= 0 ? chapters[openChapterIdx] : null;

  type Row =
    | { kind: 'chapter'; ch: Chapter; idx: number }
    | { kind: 'heading'; ch: Chapter; idx: number; blockId: string; text: string };

  const rows: Row[] = openChapter
    ? openChapter.blocks
        .filter((b) => b.type === 'h2')
        .map((b) => ({ kind: 'heading', ch: openChapter, idx: openChapterIdx, blockId: b.id, text: b.text }))
    : chapters.map((ch, idx) => ({ kind: 'chapter', ch, idx }));

  const headerRows = openChapter ? 1 : 0;
  const fitAll = Math.max(1, Math.floor(boxH / ROW_H) - headerRows);
  const needsPager = rows.length > fitAll;
  const perPage = needsPager
    ? Math.max(1, Math.floor((boxH - PAGER_H) / ROW_H) - headerRows)
    : fitAll;
  const pageCount = Math.max(1, Math.ceil(rows.length / perPage));
  const safePage = Math.min(page, pageCount - 1);
  const visible = rows.slice(safePage * perPage, safePage * perPage + perPage);

  // Keep the active chapter's page in view when navigating chapters
  useEffect(() => {
    if (!openChapter) setPage(Math.floor(activeIdx / perPage));
  }, [activeIdx, perPage, openChapter]);

  const commit = (row: Row) => {
    const clean = draft.trim();
    if (clean) {
      if (row.kind === 'chapter') onRenameChapter(row.ch.id, clean);
      else onRenameHeading(row.ch.id, row.blockId, clean);
    }
    setEditingKey(null);
  };

  const rowKey = (row: Row) => (row.kind === 'chapter' ? `ch:${row.ch.id}` : `h2:${row.blockId}`);

  return (
    <div ref={boxRef} className="flex h-full min-h-0 flex-col overflow-hidden">
      {openChapter && (
        <button
          type="button"
          onClick={() => {
            setOpenChapterId(null);
            setPage(0);
          }}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2 text-left text-[11px] font-semibold ${t.pillInactive}`}
          style={{ height: ROW_H }}
        >
          <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            Cap. {openChapterIdx + 1}: {openChapter.title}
          </span>
        </button>
      )}

      <div className="min-h-0 flex-1">
        {visible.map((row) => {
          const key = rowKey(row);
          const isActive = row.kind === 'chapter' && row.idx === activeIdx;
          const h2Count = row.kind === 'chapter' ? row.ch.blocks.filter((b) => b.type === 'h2').length : 0;
          const text = row.kind === 'chapter' ? row.ch.title : row.text;
          return (
            <div
              key={key}
              className={`group flex items-center gap-1 rounded-lg px-1.5 text-xs ${
                isActive ? t.pillActive : t.pillInactive
              } ${row.kind === 'heading' ? 'pl-4' : ''}`}
              style={{ height: ROW_H - 2, marginBottom: 2 }}
            >
              {editingKey === key ? (
                <>
                  <input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commit(row);
                      if (e.key === 'Escape') setEditingKey(null);
                    }}
                    className={`min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs ${t.inputClass}`}
                  />
                  <button type="button" onClick={() => commit(row)} className="rounded p-0.5 text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onGo(row.idx, row.kind === 'heading' ? row.blockId : undefined)}
                    className="min-w-0 flex-1 truncate text-left font-medium"
                    title={text}
                  >
                    {row.kind === 'chapter' && (
                      <span className="font-mono-tech mr-1.5 opacity-60">
                        {String(row.idx + 1).padStart(2, '0')}
                      </span>
                    )}
                    {text}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingKey(key);
                      setDraft(text);
                    }}
                    title="Renombrar"
                    className="rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-75 hover:!opacity-100"
                  >
                    <Edit3 className="h-3 w-3" />
                  </button>
                  {h2Count > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenChapterId(row.ch.id);
                        setPage(0);
                      }}
                      title={`Ver ${h2Count} subtítulo${h2Count === 1 ? '' : 's'}`}
                      className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] opacity-70 hover:opacity-100"
                    >
                      {h2Count}
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
        {rows.length === 0 && (
          <p className={`px-2 py-2 text-[11px] ${t.mutedText}`}>Este capítulo no tiene subtítulos.</p>
        )}
      </div>

      {needsPager && (
        <div className="flex shrink-0 items-center justify-between px-1" style={{ height: PAGER_H }}>
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage(safePage - 1)}
            className={`rounded-lg p-1 disabled:opacity-30 ${t.pillInactive}`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className={`font-mono-tech text-[10px] ${t.mutedText}`}>
            {safePage + 1} / {pageCount}
          </span>
          <button
            type="button"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage(safePage + 1)}
            className={`rounded-lg p-1 disabled:opacity-30 ${t.pillInactive}`}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
