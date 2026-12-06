import React from 'react';
import { ArrowRight, Check, CheckSquare, ImageOff, Square } from 'lucide-react';
import { getThemeTokens } from '../lib/theme';
import type { ExtractedImage, VisualTheme, WorkspaceView } from '../types/studio';

interface ImageSelectorViewProps {
  theme: VisualTheme;
  images: ExtractedImage[];
  onToggleImage: (id: string) => void;
  onSelectAll: (selected: boolean) => void;
  onNavigate: (view: WorkspaceView) => void;
}

export const ImageSelectorView: React.FC<ImageSelectorViewProps> = ({
  theme,
  images,
  onToggleImage,
  onSelectAll,
  onNavigate,
}) => {
  const t = getThemeTokens(theme);
  const selectedCount = images.filter((i) => i.selected).length;

  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col justify-center gap-5 py-4">
      <div className={`rounded-2xl p-6 ${t.cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4 border-current/10">
          <div>
            <h2 className={`font-serif text-[26px] leading-tight font-normal tracking-[-0.01em] ${t.titleText}`}>
              Selector de Imágenes Extraídas
            </h2>
            <p className={`mt-1 text-xs ${t.mutedText}`}>
              Destildá logos universitarios, carátulas o adornos que no quieras incluir en tu EPUB.{' '}
              <span className="font-mono-tech font-semibold">
                {selectedCount}/{images.length} seleccionadas
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {images.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => onSelectAll(true)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium ${t.secondaryBtn}`}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  Todas
                </button>
                <button
                  type="button"
                  onClick={() => onSelectAll(false)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium ${t.secondaryBtn}`}
                >
                  <Square className="h-3.5 w-3.5" />
                  Ninguna
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onNavigate('mode')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs ${t.primaryBtn}`}
            >
              Continuar a Modo
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {images.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <ImageOff className={`mb-3 h-10 w-10 ${t.mutedText}`} strokeWidth={1.4} />
            <p className={`text-sm font-medium ${t.titleText}`}>
              No se detectaron imágenes incrustadas en este PDF
            </p>
            <p className={`mt-1 text-xs ${t.mutedText}`}>
              Podés continuar directamente al paso de Modo de Conversión.
            </p>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {images.map((img) => (
              <div
                key={img.id}
                onClick={() => onToggleImage(img.id)}
                role="checkbox"
                aria-checked={img.selected}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    onToggleImage(img.id);
                  }
                }}
                className={`group cursor-pointer overflow-hidden rounded-xl border transition-all ${
                  img.selected
                    ? t.isDusk
                      ? 'border-[#FFFFFF]/70 bg-black/35 ring-1 ring-[#FFFFFF]/40'
                      : 'border-[#1565B8] bg-[#EFF6FF]/60 ring-1 ring-[#1565B8]/35'
                    : t.isDusk
                      ? 'border-white/10 bg-black/20 opacity-55 hover:opacity-85'
                      : 'border-slate-200 bg-slate-50 opacity-60 hover:opacity-90'
                }`}
              >
                <div className="relative flex h-40 items-center justify-center bg-white/95 p-3">
                  <img
                    src={img.objectUrl}
                    alt={img.caption || `Figura ${img.id}`}
                    className="max-h-full max-w-full object-contain"
                    onError={(e) => {
                      // Fall back to the embedded base64 if the object URL failed
                      const el = e.currentTarget;
                      if (img.base64 && el.dataset.fallback !== '1') {
                        el.dataset.fallback = '1';
                        el.src = `data:${img.mimeType};base64,${img.base64}`;
                      }
                    }}
                  />
                  {img.source && img.source !== 'pdf' && (
                    <span className="font-mono-tech absolute top-2.5 left-2.5 rounded-md bg-[#09090B]/85 px-2 py-0.5 text-[10px] font-semibold text-[#FFFFFF]">
                      {img.source === 'ai-chart'
                        ? 'GRÁFICO IA'
                        : img.source === 'user'
                          ? 'SUBIDA'
                          : 'ILUSTRACIÓN IA'}
                    </span>
                  )}
                  {/* Checkbox Badge */}
                  <span
                    className={`absolute top-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded-lg border transition-colors ${
                      img.selected
                        ? t.isDusk
                          ? 'border-[#FFFFFF] bg-[#09090B] text-[#FFFFFF]'
                          : 'border-[#1565B8] bg-[#1565B8] text-white'
                        : 'border-slate-400 bg-white/90 text-transparent'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </span>
                </div>

                <div className="flex items-center justify-between px-3 py-2 text-[11px]">
                  <span className={`font-mono-tech font-semibold ${t.titleText}`}>
                    {img.tag}
                  </span>
                  <span className={`font-mono-tech ${t.mutedText}`}>
                    Pág {img.pageNumber} · {img.width}×{img.height}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
