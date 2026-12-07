import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, FileText, FileUp, Trash2 } from 'lucide-react';
import { getThemeTokens } from '../lib/theme';
import { ShinyBorder } from './ui/shiny-border';
import type { ParsedPdfDocument, PdfProgressState, VisualTheme } from '../types/studio';
import type { PdfPageLayout } from '../lib/pdf/pdfProcessor';

let logoIntroPlayed = false;

interface UploadWorkspaceViewProps {
  theme: VisualTheme;
  parsedPdf: ParsedPdfDocument | null;
  progress: PdfProgressState;
  errorMsg: string | null;
  onFileSelected: (file: File) => void;
  onReset: () => void;
  pdfLayout: PdfPageLayout;
  onPdfLayoutChange: (layout: PdfPageLayout) => void;
}

const LAYOUT_OPTIONS: Array<{ id: PdfPageLayout; label: string; hint: string }> = [
  { id: 'auto', label: 'Automático', hint: 'Detecta solo si cada hoja tiene una o dos páginas' },
  { id: 'single', label: 'Página simple', hint: 'Una página por hoja' },
  { id: 'double', label: 'Doble página', hint: 'Libro abierto: dos páginas por hoja (izquierda y después derecha)' },
];

/**
 * Home: only the drop zone. The step bar appears above it once a PDF is loaded.
 */
export const UploadWorkspaceView: React.FC<UploadWorkspaceViewProps> = ({
  theme,
  parsedPdf,
  progress,
  errorMsg,
  onFileSelected,
  onReset,
  pdfLayout,
  onPdfLayoutChange,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // Logo intro plays once per page load, after the splash screen is gone.
  const [logoIntro, setLogoIntro] = useState<'pending' | 'play' | 'done'>(() =>
    logoIntroPlayed ? 'done' : 'pending',
  );
  useEffect(() => {
    if (logoIntro !== 'pending') return;
    const start = () => {
      logoIntroPlayed = true;
      setLogoIntro('play');
    };
    if (window.__folioReady) {
      start();
      return;
    }
    window.addEventListener('folio:ready', start, { once: true });
    return () => window.removeEventListener('folio:ready', start);
  }, [logoIntro]);
  const t = getThemeTokens(theme);

  const isProcessing =
    progress.stage !== 'idle' && progress.stage !== 'done' && progress.stage !== 'error';

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const pdf = Array.from(files).find(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (pdf) onFileSelected(pdf);
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-2xl flex-col justify-center gap-4 py-[clamp(96px,22vh,180px)]">
      <div className="relative">
      {/* Brand: sits above the box (so the box stays centered) and, on first load, rises from behind it */}
      <img
        src="/logocompleto.svg"
        alt="Folio"
        className={`pointer-events-none absolute bottom-full left-1/2 z-0 mb-[clamp(10px,2.5vh,24px)] h-auto w-[clamp(130px,24vh,240px)] -translate-x-1/2 drop-shadow-[0_6px_18px_rgba(0,0,0,0.18)] select-none ${
          logoIntro === 'pending' ? 'folio-logo-hidden' : logoIntro === 'play' ? 'folio-logo-rise' : ''
        }`}
        draggable={false}
        onAnimationEnd={() => setLogoIntro('done')}
      />

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`relative z-10 rounded-2xl p-4 transition-all ${t.cardClass} ${
          isDragging ? 'ring-2 ring-white' : ''
        }`}
      >
        <ShinyBorder accentColor="#ffffff" accentSoftColor="#ffffff" cornerRadius={16} />
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div
          onClick={() => !isProcessing && inputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/30 px-6 py-9 text-center [@media(max-height:720px)]:py-6 transition-colors hover:border-white/70 hover:bg-white/5"
        >
          <div className={`mb-3 flex h-12 w-12 items-center justify-center rounded-2xl ${t.accentBadge}`}>
            <FileUp className="h-6 w-6" strokeWidth={1.6} />
          </div>
          <h2 className="font-serif text-[26px] leading-tight font-normal tracking-[-0.01em] text-white">
            {parsedPdf ? 'Cargar otro PDF' : 'Arrastrá o seleccioná tu documento PDF'}
          </h2>
          <p className="mt-1 max-w-md text-sm text-white/70">
            Se procesa en tu navegador, sin subirlo a ningún servidor.
          </p>
          <button
            type="button"
            disabled={isProcessing}
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
            className={`mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs transition-colors disabled:opacity-50 ${t.primaryBtn}`}
          >
            <FileText className="h-4 w-4" />
            Seleccionar archivo .PDF
          </button>
        </div>

        {/* Page layout of the PDF */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 px-1">
          <span className="text-[11px] text-white/65">Formato del PDF:</span>
          <div className="inline-flex rounded-xl border border-white/20 bg-black/20 p-0.5">
            {LAYOUT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={opt.hint}
                disabled={isProcessing}
                onClick={() => opt.id !== pdfLayout && onPdfLayoutChange(opt.id)}
                aria-pressed={opt.id === pdfLayout}
                className={`rounded-lg px-3 py-1 text-[11px] transition-colors disabled:opacity-50 ${
                  opt.id === pdfLayout ? t.pillActive : t.pillInactive
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {isProcessing && (
          <div className="mt-3 px-1">
            <div className="mb-1.5 flex items-center justify-between gap-4 text-xs text-white">
              <span className="truncate">{progress.message}</span>
              <span className="font-mono-tech shrink-0 font-semibold">
                {progress.percent}%
                {progress.totalPages > 0 && ` · pág ${progress.currentPage}/${progress.totalPages}`}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full bg-white transition-all duration-200"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-100">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <div>
              <p className="font-semibold">Error al procesar el PDF</p>
              <p className="mt-0.5">{errorMsg}</p>
            </div>
          </div>
        )}

        {parsedPdf && !isProcessing && (parsedPdf.scannedPagesWithoutOcr?.length ?? 0) > 0 && (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-300/40 bg-amber-400/15 px-4 py-3 text-xs text-amber-50">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" />
            <p>
              {parsedPdf.scannedPagesWithoutOcr!.length === 1 ? 'Una página está escaneada' : `${parsedPdf.scannedPagesWithoutOcr!.length} páginas están escaneadas`}{' '}
              (son imágenes, sin texto) y no se pudieron leer: el reconocimiento de texto necesita descargar su
              diccionario de español la primera vez. Revisá tu conexión y volvé a cargar el PDF.
            </p>
          </div>
        )}

        {parsedPdf && !isProcessing && (parsedPdf.ocrPages?.length ?? 0) > 0 && (
          <p className="mt-3 px-1 text-[11px] text-white/65">
            Se reconoció el texto escaneado de {parsedPdf.ocrPages!.length} hoja
            {parsedPdf.ocrPages!.length === 1 ? '' : 's'} en tu navegador, sin IA. Si el orden no es correcto,
            probá cambiar el formato a «Doble página» o «Página simple».
          </p>
        )}

        {parsedPdf && !isProcessing && (
          <div className="mt-3 flex items-center justify-between gap-3 px-1 text-xs text-white/80">
            <span className="truncate">
              Cargado: <strong className="text-white">{parsedPdf.fileName}</strong> ·{' '}
              {parsedPdf.totalPages} pág. · {parsedPdf.images.length} figuras
            </span>
            <button
              type="button"
              onClick={onReset}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-rose-300 transition-colors hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" /> Quitar
            </button>
          </div>
        )}
      </div>
      </div>
    </div>
  );
};
