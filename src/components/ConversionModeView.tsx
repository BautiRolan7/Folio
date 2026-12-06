import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookCheck,
  Check,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Square,
  Zap,
} from 'lucide-react';
import { getThemeTokens } from '../lib/theme';
import type {
  ConversionConfig,
  ParsedPdfDocument,
  SummaryProgressState,
  SummaryStyle,
  TextModificationLevel,
  VisualTheme,
} from '../types/studio';

interface ConversionModeViewProps {
  theme: VisualTheme;
  parsedPdf: ParsedPdfDocument;
  selectedImageCount: number;
  config: ConversionConfig;
  onConfigChange: (config: ConversionConfig) => void;
  hasApiKey: boolean;
  geminiModel: string;
  onOpenApiModal: () => void;
  onExecute: () => void;
  onCancel: () => void;
  progress: SummaryProgressState;
}

export const ConversionModeView: React.FC<ConversionModeViewProps> = ({
  theme,
  parsedPdf,
  selectedImageCount,
  config,
  onConfigChange,
  hasApiKey,
  geminiModel,
  onOpenApiModal,
  onExecute,
  onCancel,
  progress,
}) => {
  const t = getThemeTokens(theme);
  const targetWords = config.targetPages * 280;
  const estimatedChunks = Math.max(1, Math.ceil(parsedPdf.totalPages / 12));
  const isRunningAi = progress.status === 'running';

  const requiresAi =
    config.textModification !== 'none' ||
    config.includeCharts ||
    (config.includeImages && config.createMissingImages);

  const originalEquivPages = Math.max(1, Math.round(parsedPdf.wordCount / 280));

  const handleSelectTextLevel = (level: TextModificationLevel) => {
    let nextPages = config.targetPages;
    if (level === 'low') {
      nextPages = Math.max(1, Math.min(80, Math.round(originalEquivPages * 0.85)));
    } else if (level === 'medium') {
      nextPages = Math.max(1, Math.min(80, Math.round(originalEquivPages * 0.5)));
    } else if (level === 'high') {
      nextPages = Math.max(1, Math.min(80, Math.round(originalEquivPages * 0.25)));
    }
    onConfigChange({
      ...config,
      textModification: level,
      targetPages: nextPages,
    });
  };

  const modificationLevels: Array<{
    id: TextModificationLevel;
    title: string;
    badge: string;
    desc: string;
  }> = [
    {
      id: 'none',
      title: 'Palabras tal cual',
      badge: '0% · LITERAL',
      desc: 'Conserva el 100% del texto original reconstruido sin cambiar ninguna palabra.',
    },
    {
      id: 'low',
      title: 'Modificar poco',
      badge: '~15% · LIGERO',
      desc: 'Pulido editorial suave conservando vocabulario, ejemplos y 80–90% del texto.',
    },
    {
      id: 'medium',
      title: 'Modificar medio',
      badge: '~50% · EQUILIBRADO',
      desc: 'Adaptación didáctica balanceada y condensación clara para estudiar.',
    },
    {
      id: 'high',
      title: 'Modificar mucho',
      badge: '~75% · SÍNTESIS',
      desc: 'Reestructuración profunda en conceptos clave, definiciones y fórmulas.',
    },
  ];

  const styleOptions: Array<{
    id: SummaryStyle;
    title: string;
    desc: string;
  }> = [
    {
      id: 'prose',
      title: 'Prosa fluida de lectura',
      desc: 'Párrafos explicativos conectados para estudiar de corrido.',
    },
    {
      id: 'outline',
      title: 'Esquema estructurado',
      desc: 'Subtítulos claros, conceptos clave en negrita y viñetas.',
    },
    {
      id: 'exam',
      title: 'Síntesis de examen',
      desc: 'Definiciones precisas, fórmulas, datos duros y causa-efecto.',
    },
  ];

  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col justify-center gap-5 py-4">
      <div className={`space-y-5 rounded-2xl p-6 ${t.cardClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4 border-current/10">
          <div>
            <h2 className={`font-serif text-[26px] leading-tight font-normal tracking-[-0.01em] ${t.titleText}`}>
              Configuración del Documento EPUB
            </h2>
            <p className={`mt-0.5 text-xs ${t.mutedText}`}>
              Definí cuánto modificar el texto original y si querés incluir o crear imágenes y gráficos explicativos.
            </p>
          </div>

          <span
            className={`font-mono-tech inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${t.accentBadge}`}
          >
            {requiresAi ? (
              <>
                MODO IA ({geminiModel})
              </>
            ) : (
              <>
                <Zap className="h-3 w-3" />
                INSTANTÁNEO · SIN API
              </>
            )}
          </span>
        </div>

        {/* 1. NIVEL DE MODIFICACIÓN DEL TEXTO */}
        <div>
          <div className={`mb-2 text-xs font-semibold ${t.titleText}`}>
            1. Modificación del texto original
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {modificationLevels.map((lvl) => {
              const active = config.textModification === lvl.id;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => handleSelectTextLevel(lvl.id)}
                  className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all ${
                    active
                      ? t.isDusk
                        ? 'border-[#FFFFFF] bg-[#FFFFFF]/14 text-white ring-1 ring-[#FFFFFF]/40'
                        : 'border-[#1565B8] bg-[#EFF6FF] text-[#0F172A] ring-1 ring-[#1565B8]/35'
                      : `${t.cardSubtleClass} opacity-85 hover:opacity-100`
                  }`}
                >
                  <div>
                    <span
                      className={`font-mono-tech inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        active ? t.accentBadge : 'bg-slate-500/15 text-slate-400'
                      }`}
                    >
                      {lvl.badge}
                    </span>
                    <div className="mt-2 text-xs font-semibold">{lvl.title}</div>
                    <p className={`mt-1 text-[11px] leading-relaxed ${t.mutedText}`}>
                      {lvl.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. AGREGAR IMÁGENES (SÍ / NO) & AGREGAR GRÁFICOS (SÍ / NO) */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Agregar Imágenes */}
          <div className={`rounded-xl p-4 ${t.cardSubtleClass}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-sky-400" />
                <div>
                  <div className={`text-xs font-semibold ${t.titleText}`}>
                    2. Agregar imágenes
                  </div>
                  <p className={`text-[11px] ${t.mutedText}`}>
                    {selectedImageCount} figura(s) seleccionada(s) del PDF
                  </p>
                </div>
              </div>

              <div
                className={`inline-flex rounded-lg p-0.5 ${
                  t.isDusk ? 'bg-black/40 border border-white/10' : 'bg-white border border-[#1565B8]/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, includeImages: true })}
                  className={`rounded-md px-3 py-1 text-xs transition-colors ${
                    config.includeImages ? t.pillActive : t.pillInactive
                  }`}
                >
                  Sí
                </button>
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, includeImages: false })}
                  className={`rounded-md px-3 py-1 text-xs transition-colors ${
                    !config.includeImages ? t.pillActive : t.pillInactive
                  }`}
                >
                  No
                </button>
              </div>
            </div>

            {config.includeImages && (
              <div className={`mt-3 space-y-2 border-t pt-3 ${t.dividerClass}`}>
                <label className="group flex cursor-pointer items-start gap-2.5 text-[11px]">
                  <input
                    type="checkbox"
                    checked={config.createMissingImages}
                    onChange={(e) =>
                      onConfigChange({
                        ...config,
                        createMissingImages: e.target.checked,
                      })
                    }
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-white/60 ${
                      config.createMissingImages
                        ? 'border-white bg-white text-[#09090B]'
                        : 'border-white/35 bg-white/5 text-transparent group-hover:border-white/70'
                    }`}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className={`leading-snug ${t.bodyText}`}>
                    <strong>Crear ilustraciones/esquemas con IA</strong> si un tema clave no tiene imagen en el PDF.
                  </span>
                </label>

                {config.textModification !== 'none' && selectedImageCount > 0 && (
                  <div className="flex flex-wrap gap-3 pt-1 text-[11px]">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="pdf-img-strategy"
                        checked={config.imageStrategy === 'keep-all'}
                        onChange={() =>
                          onConfigChange({ ...config, imageStrategy: 'keep-all' })
                        }
                      />
                      <span className={t.mutedText}>Conservar todas las del PDF</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="pdf-img-strategy"
                        checked={config.imageStrategy === 'ai-filter'}
                        onChange={() =>
                          onConfigChange({ ...config, imageStrategy: 'ai-filter' })
                        }
                      />
                      <span className={t.mutedText}>Que la IA filtre solo las útiles</span>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Agregar Gráficos */}
          <div className={`rounded-xl p-4 ${t.cardSubtleClass}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-amber-400" />
                <div>
                  <div className={`text-xs font-semibold ${t.titleText}`}>
                    3. Agregar gráficos explicativos
                  </div>
                  <p className={`text-[11px] ${t.mutedText}`}>
                    Barras, líneas, torta, timelines, flujos y comparativos
                  </p>
                </div>
              </div>

              <div
                className={`inline-flex rounded-lg p-0.5 ${
                  t.isDusk ? 'bg-black/40 border border-white/10' : 'bg-white border border-[#1565B8]/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, includeCharts: true })}
                  className={`rounded-md px-3 py-1 text-xs transition-colors ${
                    config.includeCharts ? t.pillActive : t.pillInactive
                  }`}
                >
                  Sí
                </button>
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, includeCharts: false })}
                  className={`rounded-md px-3 py-1 text-xs transition-colors ${
                    !config.includeCharts ? t.pillActive : t.pillInactive
                  }`}
                >
                  No
                </button>
              </div>
            </div>

            <p className={`mt-3 border-t pt-3 text-[11px] leading-relaxed ${t.dividerClass} ${t.mutedText}`}>
              {config.includeCharts
                ? config.textModification === 'none'
                  ? 'La IA analizará tus párrafos y creará gráficos PNG nítidos donde haya datos, procesos o comparaciones, manteniendo el texto 100% literal.'
                  : 'La IA creará gráficos PNG de alta resolución y los insertará automáticamente debajo de cada explicación.'
                : 'No se generarán gráficos nuevos para este documento.'}
            </p>
          </div>
        </div>

        {/* CONTROLES DE EXTENSIÓN Y ESTILO (Cuando se modifica el texto: Poco / Medio / Mucho) */}
        {config.textModification !== 'none' && (
          <div className="space-y-4">
            <div className={`rounded-xl p-4 ${t.cardSubtleClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <label
                    htmlFor="target-pages-input"
                    className={`text-xs font-semibold ${t.titleText}`}
                  >
                    Extensión objetivo en páginas de estudio
                  </label>
                  <p className={`text-[11px] ${t.mutedText}`}>
                    Presupuesto calculado a 280 palabras por página (original: ~{originalEquivPages} págs. estándar).
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    id="target-pages-input"
                    type="number"
                    min={1}
                    max={80}
                    value={config.targetPages}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(80, Number(e.target.value) || 1));
                      onConfigChange({ ...config, targetPages: val });
                    }}
                    className={`font-mono-tech w-20 rounded-lg px-2.5 py-1.5 text-center text-sm font-semibold ${t.inputClass}`}
                  />
                  <span className={`font-mono-tech rounded-lg px-3 py-1.5 text-xs font-semibold ${t.accentBadge}`}>
                    ~{targetWords.toLocaleString('es-AR')} palabras
                  </span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <span className={`font-mono-tech text-[11px] ${t.mutedText}`}>1 pág</span>
                <input
                  type="range"
                  min={1}
                  max={60}
                  value={Math.min(60, config.targetPages)}
                  onChange={(e) =>
                    onConfigChange({
                      ...config,
                      targetPages: Number(e.target.value),
                    })
                  }
                  className={`studio-range flex-1 ${
                    t.isDusk ? 'text-[#FFFFFF]' : 'text-[#1565B8]'
                  }`}
                />
                <span className={`font-mono-tech text-[11px] ${t.mutedText}`}>60 págs</span>
              </div>
            </div>

            <div>
              <div className={`mb-2 text-xs font-semibold ${t.titleText}`}>
                Estilo de redacción
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {styleOptions.map((opt) => {
                  const selected = config.style === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onConfigChange({ ...config, style: opt.id })}
                      className={`rounded-xl border p-3 text-left transition-all ${
                        selected
                          ? t.isDusk
                            ? 'border-[#FFFFFF] bg-[#FFFFFF]/12 text-white'
                            : 'border-[#1565B8] bg-[#EFF6FF] text-[#0F172A]'
                          : `${t.cardSubtleClass} opacity-80 hover:opacity-100`
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.title}</div>
                      <p className={`mt-0.5 text-[11px] leading-relaxed ${t.mutedText}`}>
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* API Key Warning if AI required */}
        {requiresAi && !hasApiKey && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/12 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span className={t.bodyText}>
                Esta combinación requiere tu API Key de <strong>Google Gemini</strong> para procesar el texto o crear gráficos/ilustraciones.
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenApiModal}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${t.primaryBtn}`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Configurar API Key
            </button>
          </div>
        )}

        {/* Execute Bar */}
        <div className={`flex flex-wrap items-center justify-between gap-4 rounded-xl p-4 ${t.cardSubtleClass}`}>
          <div className="space-y-0.5 text-xs">
            <div className={`font-medium ${t.titleText}`}>
              Resumen de configuración ({parsedPdf.totalPages} págs. fuente)
            </div>
            <div className={`font-mono-tech text-[11px] ${t.mutedText}`}>
              {requiresAi
                ? parsedPdf.totalPages > 12
                  ? `Chunking automático: ${estimatedChunks} bloques de ≤12 págs. con ${geminiModel}`
                  : `Bloque único procesado con ${geminiModel}`
                : 'Generación instantánea 100% local (sin llamadas a API)'}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isRunningAi && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-300 hover:bg-rose-500/25"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Cancelar
              </button>
            )}

            <button
              type="button"
              disabled={isRunningAi}
              onClick={requiresAi && !hasApiKey ? onOpenApiModal : onExecute}
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs transition-all disabled:opacity-60 ${t.primaryBtn}`}
            >
              {isRunningAi ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Procesando bloque {progress.currentChunk}/{progress.totalChunks}...
                </>
              ) : requiresAi ? (
                <>
                  {hasApiKey ? 'Generar Documento EPUB' : 'Ingresar API Key'}
                  <ArrowRight className="h-4 w-4" />
                </>
              ) : (
                <>
                  <BookCheck className="h-4 w-4" />
                  Generar Vista Previa EPUB
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>

        {progress.status === 'running' && (
          <div className={`rounded-xl p-3.5 ${t.cardSubtleClass}`}>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className={t.bodyText}>{progress.message}</span>
              <span className={`font-mono-tech font-semibold ${t.titleText}`}>
                {progress.currentChunk}/{progress.totalChunks}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-500/25">
              <div
                className={`h-full transition-all duration-300 ${
                  t.isDusk ? 'bg-[#FFFFFF]' : 'bg-[#1565B8]'
                }`}
                style={{
                  width: `${Math.round(
                    (progress.currentChunk / Math.max(1, progress.totalChunks)) * 100,
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {progress.status === 'error' && progress.error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold">Error en Gemini API</p>
              <p className="mt-0.5">{progress.error}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
