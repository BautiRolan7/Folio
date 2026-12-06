import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Send, TextSelect, X } from 'lucide-react';
import type { AgentScope } from '../App';
import type { ThemeTokens } from '../lib/theme';

export interface AgentTarget {
  chapterId: string;
  startBlockId: string;
  endBlockId: string;
  text: string;
}

interface LogEntry {
  id: number;
  role: 'user' | 'agent' | 'error';
  text: string;
  scope?: AgentScope;
}

interface AgentPanelProps {
  t: ThemeTokens;
  hasApiKey: boolean;
  target: AgentTarget | null;
  onClearTarget: () => void;
  scope: AgentScope;
  onScopeChange: (scope: AgentScope) => void;
  chapterTitle: string;
  chapterCount: number;
  focusSignal: number;
  onRun: (
    scope: AgentScope,
    instruction: string,
    onProgress: (msg: string) => void,
  ) => Promise<string>;
  onClose?: () => void;
  /** Render without its own card/header (inside another panel). */
  embedded?: boolean;
}

const QUICK_ACTIONS: Array<{ label: string; instruction: string }> = [
  { label: 'Simplificar', instruction: 'Reescribilo con un lenguaje más simple y claro, sin perder información.' },
  { label: 'Corregir', instruction: 'Corregí ortografía, puntuación y gramática sin cambiar el contenido.' },
  { label: 'Resumir', instruction: 'Resumilo a lo esencial, manteniendo los conceptos clave.' },
  { label: 'Ampliar', instruction: 'Ampliá la explicación con más detalle y un ejemplo breve.' },
  { label: 'Viñetas', instruction: 'Convertilo en una lista de viñetas concisa.' },
  { label: 'Resaltar claves', instruction: 'Marcá en **negrita** los conceptos y términos clave, sin cambiar el texto.' },
];

const SCOPE_LABEL: Record<AgentScope, string> = {
  selection: 'Selección',
  chapter: 'Capítulo',
  document: 'Documento',
};

export const AgentPanel: React.FC<AgentPanelProps> = ({
  t,
  hasApiKey,
  target,
  onClearTarget,
  scope,
  onScopeChange,
  chapterTitle,
  chapterCount,
  focusSignal,
  onRun,
  onClose,
  embedded = false,
}) => {
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [log, setLog] = useState<LogEntry[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const idRef = useRef(0);

  useEffect(() => {
    if (focusSignal > 0) textareaRef.current?.focus();
  }, [focusSignal]);

  useEffect(() => {
    // Embedded: never scroll ancestors (the panel must stay fixed in the viewport)
    if (!embedded) logEndRef.current?.scrollIntoView({ block: 'end' });
  }, [log, busy, embedded]);

  const push = (entry: Omit<LogEntry, 'id'>) =>
    setLog((prev) => [...prev.slice(-30), { ...entry, id: ++idRef.current }]);

  const run = async (text: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    if (scope === 'selection' && !target) {
      push({ role: 'error', text: 'Marcá un fragmento del texto y tocá «Pedir a IA», o elegí Capítulo/Documento.' });
      return;
    }
    if (
      scope === 'document' &&
      !window.confirm(
        `Esto va a modificar el documento completo (${chapterCount} capítulos, uno por uno). Podés deshacerlo después. ¿Continuar?`,
      )
    ) {
      return;
    }
    push({ role: 'user', text: clean, scope });
    setInstruction('');
    setBusy(true);
    setProgress('');
    try {
      const result = await onRun(scope, clean, setProgress);
      push({ role: 'agent', text: `✓ ${result} Podés deshacerlo con «Deshacer».` });
    } catch (err) {
      push({ role: 'error', text: err instanceof Error ? err.message : 'Error inesperado.' });
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div
      className={
        embedded
          ? 'flex h-full min-h-0 flex-col gap-2.5 overflow-hidden'
          : `studio-scroll flex w-80 shrink-0 flex-col gap-3 overflow-y-auto rounded-2xl p-4 ${t.cardClass}`
      }
    >
      {!embedded && (
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <Bot className="h-4 w-4" />
            Asistente IA
          </span>
          <button type="button" onClick={onClose} className="rounded p-0.5 opacity-60 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!hasApiKey && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px]">
          Configurá tu API Key de Gemini (ícono de llave en la barra lateral) para usar el asistente.
        </p>
      )}

      {/* Scope */}
      <div>
        <span className={`font-mono-tech mb-1 block text-[10px] font-semibold uppercase tracking-wider ${t.mutedText}`}>
          ¿Qué querés modificar?
        </span>
        <div className="grid grid-cols-3 gap-1">
          {(['selection', 'chapter', 'document'] as AgentScope[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onScopeChange(s)}
              className={`rounded-lg px-2 py-1.5 text-[11px] transition-colors ${
                scope === s ? t.pillActive : t.pillInactive
              }`}
            >
              {SCOPE_LABEL[s]}
            </button>
          ))}
        </div>
        <div className={`mt-2 text-[11px] ${t.mutedText}`}>
          {scope === 'selection' &&
            (target ? (
              <div className={`flex items-start gap-1.5 rounded-lg px-2 py-1.5 ${t.cardSubtleClass}`}>
                <TextSelect className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="line-clamp-4 flex-1 italic">«{target.text}»</span>
                <button type="button" onClick={onClearTarget} className="opacity-60 hover:opacity-100" title="Quitar selección">
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              'Marcá un fragmento en el lector y tocá «Pedir a IA» en la barra flotante.'
            ))}
          {scope === 'chapter' && <>Se modificará el capítulo actual: «{chapterTitle}».</>}
          {scope === 'document' && <>Se modificarán los {chapterCount} capítulos, uno por uno.</>}
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-1">
        {QUICK_ACTIONS.map((qa) => (
          <button
            key={qa.label}
            type="button"
            disabled={busy || !hasApiKey}
            onClick={() => run(qa.instruction)}
            title={qa.instruction}
            className={`rounded-lg px-2 py-1 text-[11px] disabled:opacity-40 ${t.secondaryBtn}`}
          >
            {qa.label}
          </button>
        ))}
      </div>

      {/* Instruction */}
      <div className="flex flex-col gap-1.5">
        <textarea
          ref={textareaRef}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void run(instruction);
            }
          }}
          rows={3}
          placeholder="Ej: «explicalo como para alguien que recién empieza», «agregá un ejemplo», «pasalo a tercera persona»..."
          className={`w-full resize-none rounded-lg px-2.5 py-2 text-xs ${t.inputClass}`}
        />
        <button
          type="button"
          disabled={busy || !hasApiKey || !instruction.trim()}
          onClick={() => run(instruction)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs disabled:opacity-50 ${t.primaryBtn}`}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          {busy ? 'Trabajando...' : 'Aplicar (Ctrl+Enter)'}
        </button>
      </div>

      {/* Log */}
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden border-t border-current/12 pt-2.5">
        {log.length === 0 && !busy && !embedded && (
          <p className={`text-[11px] ${t.mutedText}`}>
            Pedile a la IA que reescriba, corrija, resuma o reorganice el texto. Los cambios se aplican directo en el lector.
          </p>
        )}
        {log.slice(embedded ? -2 : -30).map((entry) => (
          <div
            key={entry.id}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
              entry.role === 'user'
                ? `${t.cardSubtleClass} ml-6`
                : entry.role === 'error'
                  ? 'border border-red-500/40 bg-red-500/10 text-red-400'
                  : 'border border-emerald-500/35 bg-emerald-500/10'
            }`}
          >
            {entry.role === 'user' && entry.scope && (
              <span className="font-mono-tech mr-1 opacity-60">[{SCOPE_LABEL[entry.scope]}]</span>
            )}
            <span className="line-clamp-3">{entry.text}</span>
          </div>
        ))}
        {busy && (
          <div className={`inline-flex items-center gap-1.5 text-[11px] ${t.mutedText}`}>
            <Loader2 className="h-3 w-3 animate-spin" />
            {progress || 'Consultando a Gemini...'}
          </div>
        )}
        <div ref={logEndRef} />
      </div>
    </div>
  );
};
