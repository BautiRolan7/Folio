import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import { DEFAULT_GEMINI_MODEL } from '../lib/ai/geminiSummarizer';
import { getThemeTokens } from '../lib/theme';
import type { VisualTheme } from '../types/studio';

interface ApiKeyModalProps {
  isOpen: boolean;
  apiKey: string;
  model: string;
  onSave: (newKey: string, newModel: string) => void;
  onClose: () => void;
  theme: VisualTheme;
}

const PRESET_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Recomendado)' },
  { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash' },
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Solo cuentas legacy)' },
];

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  apiKey,
  model,
  onSave,
  onClose,
  theme,
}) => {
  const [draft, setDraft] = useState(apiKey);
  const [modelDraft, setModelDraft] = useState(model || DEFAULT_GEMINI_MODEL);
  const [reveal, setReveal] = useState(false);

  if (!isOpen) return null;

  const t = getThemeTokens(theme);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft.trim(), modelDraft.trim() || DEFAULT_GEMINI_MODEL);
    onClose();
  };

  const handleClear = () => {
    setDraft('');
    onSave('', modelDraft.trim() || DEFAULT_GEMINI_MODEL);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-modal-title"
    >
      <div className={`w-full max-w-md rounded-2xl p-6 ${t.cardClass}`}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${t.accentBadge}`}>
              <KeyRound className="h-4 w-4" strokeWidth={1.6} />
            </span>
            <div>
              <h2 id="api-modal-title" className={`text-xl font-bold tracking-[-0.4px] ${t.titleText}`}>
                Configuración BYOK — Google Gemini
              </h2>
              <p className={`font-mono-tech text-[11px] ${t.mutedText}`}>
                Modelo activo: {modelDraft || DEFAULT_GEMINI_MODEL}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className={`rounded-lg p-1.5 transition-colors ${t.pillInactive}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className={`mb-1.5 block text-xs font-medium ${t.bodyText}`}>
              API Key de Google AI Studio
            </label>
            <div className="relative">
              <input
                type={reveal ? 'text' : 'password'}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="AIzaSy..."
                autoComplete="off"
                className={`font-mono-tech w-full rounded-xl py-2.5 pr-10 pl-3 text-xs ${t.inputClass}`}
              />
              <button
                type="button"
                onClick={() => setReveal((v) => !v)}
                aria-label={reveal ? 'Ocultar API Key' : 'Mostrar API Key'}
                className={`absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 ${t.mutedText} hover:opacity-80`}
              >
                {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className={`mb-1.5 block text-xs font-medium ${t.bodyText}`}>
              Modelo de Gemini (Solo modo Resumen IA)
            </label>
            <select
              value={PRESET_MODELS.some((m) => m.id === modelDraft) ? modelDraft : '__custom__'}
              onChange={(e) => {
                if (e.target.value !== '__custom__') {
                  setModelDraft(e.target.value);
                }
              }}
              className={`font-mono-tech w-full rounded-xl px-3 py-2 text-xs ${t.inputClass}`}
            >
              {PRESET_MODELS.map((m) => (
                <option key={m.id} value={m.id} className="bg-[#09090B] text-white">
                  {m.label}
                </option>
              ))}
              {!PRESET_MODELS.some((m) => m.id === modelDraft) && (
                <option value="__custom__" className="bg-[#09090B] text-white">
                  Personalizado ({modelDraft})
                </option>
              )}
            </select>
            <input
              type="text"
              value={modelDraft}
              onChange={(e) => setModelDraft(e.target.value)}
              placeholder="gemini-3.5-flash-lite"
              className={`font-mono-tech mt-2 w-full rounded-xl px-3 py-2 text-xs ${t.inputClass}`}
            />
          </div>

          <div className={`flex items-start gap-2.5 rounded-xl p-3 text-xs ${t.cardSubtleClass}`}>
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <p className={t.mutedText}>
              Tu clave se guarda únicamente en el <code className="font-mono-tech">localStorage</code> de este navegador y se envía directamente a la API REST oficial de Google Gemini. El modo <strong>Transcripción Literal</strong> funciona 100% sin API Key.
            </p>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Borrar clave
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${t.secondaryBtn}`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className={`rounded-xl px-4 py-2 text-xs transition-colors ${t.primaryBtn}`}
              >
                Guardar API Key
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
