/**
 * Biblioteca de EPUBs — estante 3D (CSS 3D transforms + RAF, sin dependencias).
 * Basado en el componente "3D Book Carousel — Reading Mode" provisto por el usuario.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Library, Loader2, PenLine, Trash2 } from 'lucide-react';
import { readableTextColor } from '../lib/epub/cover';
import { getThemeTokens } from '../lib/theme';
import {
  deleteLibraryBook,
  listLibraryBooks,
  type LibraryBook,
} from '../lib/library/libraryStore';

interface ShelfBook {
  id: string;
  title: string;
  creator: string;
  color: string;
  textColor: string;
  spineW: number;
  h: number;
  rotZ: number;
  img?: string;
  meta: string;
}

const OPEN_W = 240;
const GAP = 80;
const smoothstep = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function toShelfBook(b: LibraryBook, url?: string): ShelfBook {
  const hv = hashStr(b.id);
  return {
    id: b.id,
    title: b.title,
    creator: b.creator,
    color: b.color,
    textColor: readableTextColor(b.color),
    spineW: Math.round(Math.max(20, Math.min(70, 18 + b.words / 350))),
    h: 300 + (hv % 81),
    rotZ: hv % 7 === 0 ? -2.5 : 0,
    img: url,
    meta: `${b.chapters} cap · ${b.words.toLocaleString('es-AR')} pal. · ${new Date(
      b.updatedAt,
    ).toLocaleDateString('es-AR')}`,
  };
}

interface LibraryViewProps {
  refreshKey: number;
  onEdit: (book: LibraryBook) => Promise<void>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({ refreshKey, onEdit }) => {
  const t = getThemeTokens();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [records, setRecords] = useState<LibraryBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [coverUrls, setCoverUrls] = useState<Map<string, string>>(new Map());
  const [activeTitle, setActiveTitle] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    let alive = true;
    listLibraryBooks()
      .then((list) => alive && setRecords(list))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!records) return;
    const map = new Map<string, string>();
    for (const r of records) {
      if (r.coverBlob) map.set(r.id, URL.createObjectURL(r.coverBlob));
    }
    setCoverUrls(map);
    return () => map.forEach((u) => URL.revokeObjectURL(u));
  }, [records]);

  const books = useMemo(
    () => (records ?? []).map((r) => toShelfBook(r, coverUrls.get(r.id))),
    [records, coverUrls],
  );

  const handleDownload = (id: string) => {
    const rec = records?.find((r) => r.id === id);
    if (!rec) return;
    const url = URL.createObjectURL(rec.epubBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = rec.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleEdit = async (id: string) => {
    const rec = records?.find((r) => r.id === id);
    if (!rec || editingId) return;
    setEditingId(id);
    setError(null);
    try {
      await onEdit(rec);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo abrir el libro para editar.');
      setEditingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    const rec = records?.find((r) => r.id === id);
    if (!rec || !window.confirm(`¿Eliminar «${rec.title}» de la biblioteca?`)) return;
    await deleteLibraryBook(id);
    setRecords((prev) => (prev ?? []).filter((r) => r.id !== id));
  };

  return (
    <div className="relative mx-auto h-full w-full overflow-hidden rounded-2xl text-white">
      {/* Top bar: library pill · active book title · EPUB count, aligned on one row */}
      <div className="pointer-events-none absolute inset-x-4 top-4 z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-4">
        <div
          className={`pointer-events-auto flex items-center gap-2.5 justify-self-start rounded-2xl py-2 pr-4 pl-2 ${t.cardClass}`}
        >
          <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${t.accentBadge}`}>
            <Library className="h-4 w-4" strokeWidth={1.8} />
          </span>
          <span className="text-[15px] leading-none font-bold tracking-[-0.2px]">Mi biblioteca</span>
        </div>

        <div
          className={`min-w-0 max-w-[min(560px,46vw)] text-center transition-all duration-500 ${
            activeTitle ? 'opacity-100' : '-translate-y-2 opacity-0'
          }`}
        >
          {activeTitle && (
            <div className={`rounded-2xl px-6 py-2.5 ${t.cardClass}`}>
              <h1 className="truncate text-[20px] leading-[1.23] font-bold tracking-[-0.5px]">{activeTitle}</h1>
              <p className="mt-0.5 truncate text-xs text-white/70">
                {reading
                  ? 'Editá, descargá o eliminá el libro · tocá la X para cerrarlo'
                  : 'Clic en el libro para abrirlo · arrastrá o usá la rueda para recorrer'}
              </p>
            </div>
          )}
        </div>

        {records ? (
          <div
            className={`pointer-events-auto flex items-center justify-self-end rounded-2xl px-4 py-3 text-xs font-medium text-white/80 ${t.cardClass}`}
          >
            {`${records.length} EPUB${records.length === 1 ? '' : 's'}`}
          </div>
        ) : (
          <span />
        )}
      </div>

      {error && (
        <div className="lib-glass glass-noise absolute bottom-16 left-1/2 z-30 -translate-x-1/2 rounded-xl px-4 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}
      {editingId && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/10 backdrop-blur-[2px]">
          <div className="lib-glass glass-noise inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-medium">
            <Loader2 className="h-4 w-4 animate-spin" /> Abriendo el libro en el editor...
          </div>
        </div>
      )}
      {!records && (
        <div className="flex h-full items-center justify-center opacity-60">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}
      {records && records.length === 0 && (
        <div className="flex h-full items-center justify-center px-6">
          <div className="lib-glass glass-noise flex max-w-md flex-col items-center gap-2 rounded-2xl px-6 py-5 text-center">
            <p className="text-sm font-semibold">Todavía no hay EPUBs en tu biblioteca.</p>
            <p className="text-xs opacity-75">
              En el lector previo elegí un color y una portada, y tocá «Guardar en biblioteca» o
              «Descargar .epub». Cada libro aparece acá en el estante.
            </p>
          </div>
        </div>
      )}
      {records && records.length > 0 && (
        <BookShelf3D
          key={books.map((b) => b.id).join('|')}
          books={books}
          onDownload={handleDownload}
          onDelete={handleDelete}
          onEdit={handleEdit}
          onActiveChange={setActiveTitle}
          onReadingChange={setReading}
        />
      )}
    </div>
  );
};

interface BookShelf3DProps {
  books: ShelfBook[];
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
  onEdit: (id: string) => void;
  onActiveChange: (title: string | null) => void;
  onReadingChange: (reading: boolean) => void;
}

const BookShelf3D: React.FC<BookShelf3DProps> = ({
  books,
  onDownload,
  onDelete,
  onEdit,
  onActiveChange,
  onReadingChange,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const wrapperRefs = useRef<Array<HTMLDivElement | null>>([]);
  const initialIndex = books.length - 1; // most recent
  const [activeIdx, setActiveIdx] = useState(initialIndex);
  const [reading, setReading] = useState(false);

  const state = useRef({
    target: initialIndex,
    current: initialIndex,
    dragging: false,
    moved: false,
    startX: 0,
    scrollStart: 0,
    opened: -1,
    openness: new Array(books.length).fill(0) as number[],
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const spineWidths = books.map((b) => b.spineW);
    const maxH = Math.max(...books.map((b) => b.h));
    const rotZs = books.map((b) => b.rotZ);
    let raf = 0;
    let lastActive = -1;

    const fit = () => {
      const h = root.clientHeight;
      const scale = Math.max(0.55, Math.min(1, (h - 120) / 520));
      // Track sits at the vertical middle; shift down half the tallest book so the row is centered.
      if (trackRef.current)
        trackRef.current.style.transform = `translateY(${(maxH * scale) / 2}px) scale(${scale})`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(root);

    function step() {
      const s = state.current;
      s.current += (s.target - s.current) * 0.08;

      const positions: number[] = [];
      let left = 0;
      for (let i = 0; i < books.length; i++) {
        positions[i] = left;
        const eo = smoothstep(Math.max(0, 1 - Math.abs(i - s.current)));
        left += spineWidths[i] + eo * (OPEN_W - spineWidths[i]) + GAP;
      }
      const getCenter = (i: number) => {
        const eo = smoothstep(Math.max(0, 1 - Math.abs(i - s.current)));
        return positions[i] + (spineWidths[i] + eo * (OPEN_W - spineWidths[i])) / 2;
      };
      const prev = Math.max(0, Math.floor(s.current));
      const next = prev + 1;
      const frac = s.current - prev;
      const c1 = getCenter(prev);
      const c2 = next < books.length ? getCenter(next) : c1;
      const cameraX = c1 * (1 - frac) + c2 * frac;

      const active = Math.max(0, Math.min(books.length - 1, Math.round(s.current)));
      if (active !== lastActive) {
        lastActive = active;
        setActiveIdx(active);
      }

      // How open the currently opened book is (0..1): used to fade the rest of the shelf.
      const openAmount = s.opened >= 0 ? s.openness[s.opened] : Math.max(0, ...s.openness);

      wrapperRefs.current.forEach((el, i) => {
        if (!el) return;
        const diff = i - s.current;
        const eo = smoothstep(Math.max(0, 1 - Math.abs(diff)));
        let x = positions[i] - cameraX + (1 - eo) * (spineWidths[i] / 2);
        let z = eo * 60;
        const y = 0;
        const rotateY = (1 - eo) * 90;
        const zIndex = Math.round(100 - Math.abs(diff) * 10);
        const scale = 1 + eo * 0.05;
        const rotZ = rotZs[i] * (1 - eo);

        const target = s.opened === i ? 1 : 0;
        s.openness[i] += (target - s.openness[i]) * 0.06;
        const cOpen = s.openness[i];
        const easeRise = smoothstep(Math.min(1, cOpen * 2));
        const easeSwing = smoothstep(Math.max(0, (cOpen - 0.5) * 2));
        // Open in place: slide so the open spread is centered, come slightly forward.
        x += easeSwing * (OPEN_W / 2);
        z += easeRise * 70;

        const isOpenBook = s.opened === i || (s.opened === -1 && cOpen > 0.01);
        const fade = isOpenBook ? 1 : 1 - smoothstep(Math.min(1, openAmount * 1.6));
        el.style.opacity = fade.toFixed(3);
        el.style.visibility = fade < 0.02 ? 'hidden' : 'visible';
        el.style.pointerEvents = fade < 0.5 ? 'none' : 'auto';

        el.style.zIndex = String(zIndex);
        el.style.transform = `translateX(${x}px) translateY(${y}px) translateZ(${z}px) scale(${scale}) rotateZ(${rotZ}deg)`;
        const inner = el.querySelector<HTMLElement>('.bc-book');
        if (inner) inner.style.transform = `rotateY(${rotateY}deg)`;
        const hinge = el.querySelector<HTMLElement>('.bc-hinge');
        if (hinge)
          hinge.style.transform = `translateZ(${spineWidths[i] / 2}px) rotateY(${easeSwing * -140}deg)`;
        const spine = el.querySelector<HTMLElement>('.bc-spine');
        if (spine) spine.style.filter = `brightness(${0.6 + eo * 0.4})`;
      });

      if (progressRef.current) {
        const denom = Math.max(1, books.length - 1);
        progressRef.current.style.width = `${(s.current / denom) * 100}%`;
      }
      raf = requestAnimationFrame(step);
    }
    raf = requestAnimationFrame(step);

    const clamp = (v: number) => Math.max(0, Math.min(v, books.length - 1));
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (state.current.opened !== -1) return;
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      state.current.target = clamp(state.current.target + Math.sign(d) * 0.3);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (state.current.opened !== -1) return;
      state.current.dragging = true;
      state.current.moved = false;
      state.current.startX = e.clientX;
      state.current.scrollStart = state.current.target;
    };
    const onPointerMove = (e: PointerEvent) => {
      const s = state.current;
      if (!s.dragging || s.opened !== -1) return;
      if (Math.abs(e.clientX - s.startX) > 4) s.moved = true;
      s.target = clamp(s.scrollStart + (e.clientX - s.startX) * -0.01);
    };
    const onPointerUp = () => {
      state.current.dragging = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') state.current.target = clamp(Math.round(state.current.target) + 1);
      if (e.key === 'ArrowLeft') state.current.target = clamp(Math.round(state.current.target) - 1);
      if (e.key === 'Escape') {
        state.current.opened = -1;
        setReading(false);
      }
    };

    root.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      root.removeEventListener('wheel', onWheel);
      root.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKey);
    };
  }, [books]);

  const handleClick = (i: number) => {
    const s = state.current;
    if (s.moved) return;
    if (Math.round(s.current) === i) {
      const nextOpen = s.opened === i ? -1 : i;
      s.opened = nextOpen;
      setReading(nextOpen !== -1);
    } else {
      s.target = i;
    }
  };

  const closeReading = () => {
    state.current.opened = -1;
    setReading(false);
  };

  const activeTitle = books[activeIdx]?.title ?? null;
  useEffect(() => {
    onActiveChange(activeTitle);
  }, [activeTitle, onActiveChange]);
  useEffect(() => {
    onReadingChange(reading);
  }, [reading, onReadingChange]);
  useEffect(() => () => onActiveChange(null), [onActiveChange]);

  return (
    <div ref={rootRef} className="bc-root absolute inset-0 select-none">
      <style>{SHELF_CSS}</style>

      <button
        type="button"
        className={`bc-close lib-glass glass-noise ${reading ? 'visible' : ''}`}
        onClick={closeReading}
        aria-label="Cerrar libro"
      >
        <div className="bc-close-wrap">
          <span className="bc-line bc-line-1" />
          <span className="bc-line bc-line-2" />
        </div>
      </button>

      <div className="bc-scene">
        {/* Soft white haze behind the books */}
        <div className={`bc-haze ${reading ? 'reading' : ''}`} aria-hidden="true" />
        <div ref={trackRef} className="bc-track">
          {books.map((b, i) => {
            const sW = b.spineW;
            return (
              <div
                key={b.id}
                ref={(el) => {
                  wrapperRefs.current[i] = el;
                }}
                className="bc-wrapper"
                onClick={() => handleClick(i)}
              >
                <div className="bc-book" style={{ height: `${b.h}px` }}>
                  <div className="bc-face bc-hinge" style={{ transform: `translateZ(${sW / 2}px)` }}>
                    <div className="bc-face bc-front" style={{ width: OPEN_W, background: b.color }}>
                      <div className="bc-overlay" />
                      {b.img ? (
                        <img src={b.img} alt={b.title} className="bc-cover-img" draggable={false} />
                      ) : (
                        <div className="bc-cover-text" style={{ color: b.textColor }}>
                          {b.title}
                        </div>
                      )}
                    </div>
                    <div className="bc-face bc-inside" style={{ width: OPEN_W }} />
                  </div>

                  <div className="bc-face bc-page" style={{ transform: `translateZ(${sW / 2 - 1}px)` }}>
                    <div className="bc-page-inner">
                      <div className="bc-page-eyebrow">EPUB 3</div>
                      <h3 className="bc-page-title">{b.title}</h3>
                      {b.creator && <div className="bc-page-author">{b.creator}</div>}
                      <div className="bc-page-rule" style={{ background: b.color }} />
                      <div className="bc-page-meta">{b.meta}</div>
                      <div className="bc-page-actions">
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(b.id);
                          }}
                          className="bc-btn bc-btn-primary"
                        >
                          <PenLine className="h-3.5 w-3.5" /> Editar
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownload(b.id);
                          }}
                          className="bc-btn"
                        >
                          <Download className="h-3.5 w-3.5" /> Descargar
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            closeReading();
                            onDelete(b.id);
                          }}
                          className="bc-btn"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Eliminar
                        </button>
                      </div>
                    </div>
                  </div>

                  <div
                    className="bc-face bc-back"
                    style={{ width: OPEN_W, background: b.color, transform: `rotateY(180deg) translateZ(${sW / 2}px)` }}
                  />
                  <div className="bc-face bc-spine" style={{ width: sW, left: -sW / 2, background: b.color }}>
                    <div className="bc-spine-text" style={{ color: b.textColor }}>
                      {b.title}
                    </div>
                  </div>
                  <div className="bc-face bc-pages bc-pages-right" style={{ width: sW, left: OPEN_W - sW / 2 }} />
                  <div className="bc-face bc-pages bc-pages-top" style={{ height: sW, top: -sW / 2 }} />
                  <div className="bc-face bc-pages bc-pages-bottom" style={{ height: sW, bottom: -sW / 2 }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bc-progress">
        <div ref={progressRef} className="bc-progress-bar" />
      </div>
    </div>
  );
};

const SHELF_CSS = `
.lib-glass {
  background-color: rgba(12, 22, 48, 0.48);
  -webkit-backdrop-filter: blur(16px) saturate(150%);
  backdrop-filter: blur(16px) saturate(150%);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #fff;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.bc-root { --bc-text: #ffffff; cursor: grab; }
.bc-root:active { cursor: grabbing; }

.bc-haze {
  position: absolute; left: 50%; top: 50%;
  width: min(1100px, 92%); height: 78%;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: radial-gradient(ellipse at center,
    rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.7) 35%, rgba(255,255,255,0.25) 60%, rgba(255,255,255,0) 72%);
  filter: blur(24px);
  pointer-events: none;
  transition: opacity 0.6s ease, transform 0.6s ease;
}
.bc-haze.reading { opacity: 0.95; transform: translate(-50%, -50%) scale(1.08); }

.bc-close {
  position: absolute; top: 96px; right: 18px;
  width: 44px; height: 44px;
  border-radius: 50%; cursor: pointer; z-index: 100;
  opacity: 0; pointer-events: none;
  display: flex; align-items: center; justify-content: center;
  transition: opacity 0.4s ease, transform 0.4s ease, border-color 0.4s ease;
}
.bc-close:hover { transform: scale(1.08); }
.bc-close.visible { opacity: 1; pointer-events: auto; }
.bc-close-wrap { position: relative; width: 14px; height: 14px; }
.bc-line {
  position: absolute; top: 50%; left: 0; width: 100%; height: 1px;
  background: #fff; transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
}
.bc-close.visible .bc-line-1 { transform: translateY(-50%) rotate(45deg); }
.bc-close.visible .bc-line-2 { transform: translateY(-50%) rotate(-45deg); }
.bc-close:hover .bc-line-1  { transform: translateY(-50%) rotate(135deg); }
.bc-close:hover .bc-line-2  { transform: translateY(-50%) rotate(45deg); }

.bc-scene { position: absolute; inset: 0; perspective: 3000px; overflow: hidden; }
.bc-track {
  position: absolute; bottom: 50%; left: 50%;
  transform-style: preserve-3d; transform-origin: 0 100%;
}
.bc-wrapper { position: absolute; bottom: 0; transform-style: preserve-3d; will-change: transform; cursor: pointer; }
.bc-book { position: relative; width: 240px; transform-style: preserve-3d; transform-origin: left center; }
.bc-face {
  position: absolute; backface-visibility: hidden;
  display: flex; align-items: center; justify-content: center; overflow: hidden;
}
.bc-hinge {
  position: absolute; width: 240px; height: 100%; top: 0; left: 0;
  transform-origin: left center; transform-style: preserve-3d; will-change: transform;
  /* The hinge only carries the two cover faces: it must stay 3D and never hide itself,
     otherwise the inside of the cover disappears once it swings past 90°. */
  overflow: visible; backface-visibility: visible;
}
.bc-front { width: 100%; height: 100%; top: 0; left: 0; }
.bc-inside {
  width: 100%; height: 100%; top: 0; left: 0;
  background: #e0e0e0; transform: rotateY(180deg) translateZ(1px);
  background-image: linear-gradient(to right, rgba(0,0,0,0.2) 0%, rgba(0,0,0,0) 10%);
}
.bc-page {
  width: 236px; height: calc(100% - 4px); top: 2px; left: 2px;
  background: #fdfdfd; box-sizing: border-box;
  box-shadow: inset -5px 0 10px rgba(0,0,0,0.02); border-radius: 1px 3px 3px 1px;
}
.bc-page-inner { text-align: center; padding: 18px; width: 100%; }
.bc-page-eyebrow { font-size: 10px; letter-spacing: 4px; text-transform: uppercase; color: #888; margin-bottom: 12px; }
.bc-page-title { font-size: 16px; font-weight: 500; letter-spacing: 1.5px; text-transform: uppercase; color: #111; margin: 0; line-height: 1.35; word-break: break-word; }
.bc-page-author { margin-top: 8px; font-family: var(--font-serif); font-size: 12px; font-style: italic; color: #555; }
.bc-page-rule { width: 24px; height: 2px; margin: 16px auto; }
.bc-page-meta { font-size: 10px; color: #777; letter-spacing: .3px; }
.bc-page-actions { display: flex; flex-direction: column; gap: 6px; margin-top: 18px; align-items: center; }
.bc-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: 150px; padding: 7px 10px; border-radius: 8px; font-size: 11px; font-weight: 600;
  border: 1px solid rgba(0,0,0,.15); background: #fff; color: #222; cursor: pointer;
}
.bc-btn:hover { background: #f1f1f1; }
.bc-btn-primary { background: #111; color: #fff; border-color: #111; }
.bc-btn-primary:hover { background: #333; }

.bc-overlay {
  position: absolute; inset: 0; pointer-events: none; z-index: 1;
  background: linear-gradient(to right, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0) 10%, rgba(0,0,0,0.1) 95%, rgba(0,0,0,0.2) 100%);
}
.bc-cover-img { width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.bc-cover-text {
  width: 100%; height: 100%;
  display: flex; align-items: center; justify-content: center;
  padding: 20px; box-sizing: border-box;
  font-size: 20px; font-weight: 600;
  text-transform: uppercase; letter-spacing: 1px; line-height: 1.4;
  text-align: center; word-break: break-word;
}
.bc-back { width: 240px; height: 100%; top: 0; left: 0; }
.bc-spine {
  width: 40px; height: 100%; top: 0; left: -20px;
  transform: rotateY(-90deg);
  box-shadow: inset 5px 0 10px rgba(255,255,255,0.2), inset -5px 0 10px rgba(0,0,0,0.3);
  border-right: 1px solid rgba(0,0,0,0.1);
}
.bc-spine-text {
  writing-mode: vertical-rl; text-orientation: mixed;
  transform: rotate(180deg);
  font-size: 12px; font-weight: 700;
  letter-spacing: 1px; text-transform: uppercase;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  padding: 20px 0; max-height: 100%; width: 100%;
  display: flex; align-items: center; justify-content: center;
}
.bc-pages {
  background: #f4f4f4;
  background-image: repeating-linear-gradient(to right, transparent, transparent 2px, rgba(0,0,0,0.05) 2px, rgba(0,0,0,0.05) 3px);
}
.bc-pages-right  { width: 40px; height: 100%; top: 0; left: 220px; transform: rotateY(90deg); }
.bc-pages-top    { width: 240px; height: 40px; left: 0; top: -20px; transform: rotateX(90deg);
                   background-image: repeating-linear-gradient(to bottom, transparent, transparent 2px, rgba(0,0,0,0.05) 2px, rgba(0,0,0,0.05) 3px); }
.bc-pages-bottom { width: 240px; height: 40px; left: 0; bottom: -20px; transform: rotateX(-90deg);
                   background-image: repeating-linear-gradient(to bottom, transparent, transparent 2px, rgba(0,0,0,0.05) 2px, rgba(0,0,0,0.05) 3px);
                   box-shadow: 0 0 15px 5px rgba(0,0,0,0.2); }
.bc-progress {
  position: absolute; bottom: 4%; left: 50%; transform: translateX(-50%);
  width: 200px; height: 3px; border-radius: 3px; overflow: hidden;
  background: rgba(12,22,48,0.48); backdrop-filter: blur(8px); z-index: 20;
}
.bc-progress-bar { height: 100%; width: 0%; background: var(--bc-text); will-change: width; }
@media (prefers-reduced-motion: reduce) {
  .bc-haze, .bc-close, .bc-line { transition: none !important; }
}
`;
