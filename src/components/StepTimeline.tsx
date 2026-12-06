import React from 'react';
import {
  BookOpen,
  Check,
  Download,
  FileUp,
  Images,
  Loader2,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';

export type StepStatus = 'pending' | 'current' | 'running' | 'done';

export interface StepInfo {
  id: number;
  label: string;
  subtitle: string;
  status: StepStatus;
  enabled: boolean;
}

export const STEP_ICONS: Record<number, LucideIcon> = {
  1: FileUp,
  2: Images,
  3: SlidersHorizontal,
  4: BookOpen,
  5: Download,
};

interface StepTimelineProps {
  steps: StepInfo[];
  onSelect: (id: number) => void;
  variant: 'bar' | 'card';
}

const StepDot: React.FC<{ step: StepInfo; size: number }> = ({ step, size }) => {
  const Icon = STEP_ICONS[step.id];
  const base = 'flex shrink-0 items-center justify-center rounded-full transition-colors';
  const style = { width: size, height: size };
  if (step.status === 'running') {
    return (
      <span className={`${base} bg-white text-black`} style={style}>
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      </span>
    );
  }
  if (step.status === 'current') {
    return (
      <span className={`${base} bg-white text-black shadow-[0_0_18px_rgba(255,255,255,0.35)]`} style={style}>
        <Icon className="h-3.5 w-3.5" strokeWidth={2} />
      </span>
    );
  }
  if (step.status === 'done') {
    return (
      <span className={`${base} border border-white/25 bg-black/45 text-white`} style={style}>
        <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
      </span>
    );
  }
  return (
    <span
      className={`${base} font-mono-tech border border-white/30 text-[11px] text-white/70`}
      style={style}
    >
      {step.id}
    </span>
  );
};

/**
 * The five user steps, shown either as a vertical card (home) or as a
 * horizontal timeline across the top of every step's workspace.
 */
export const StepTimeline: React.FC<StepTimelineProps> = ({ steps, onSelect, variant }) => {
  if (variant === 'card') {
    return (
      <div className="glass-noise rounded-2xl border border-white/20 bg-[rgba(12,22,48,0.48)] p-4 text-white shadow-[0_12px_40px_rgba(0,0,0,0.3)] backdrop-blur-xl">
        <p className="mb-2.5 px-1 text-[11px] font-medium tracking-wide text-white/65">
          Pasos para crear tu EPUB
        </p>
        <ol className="space-y-1">
          {steps.map((step) => (
            <li key={step.id}>
              <button
                type="button"
                disabled={!step.enabled}
                onClick={() => onSelect(step.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors enabled:hover:bg-white/10 disabled:cursor-default ${
                  step.status === 'pending' ? 'opacity-70' : ''
                }`}
              >
                <StepDot step={step} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {step.id}. {step.label}
                  </span>
                  <span className="block truncate text-[11px] text-white/60">{step.subtitle}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <nav
      aria-label="Progreso"
      className="glass-noise flex items-center gap-1 rounded-2xl border border-white/20 bg-[rgba(12,22,48,0.48)] px-3 py-2 text-white shadow-[0_10px_30px_rgba(0,0,0,0.25)] backdrop-blur-xl"
    >
      {steps.map((step, idx) => (
        <React.Fragment key={step.id}>
          <button
            type="button"
            disabled={!step.enabled}
            onClick={() => onSelect(step.id)}
            title={step.subtitle}
            className={`flex min-w-0 shrink items-center gap-2 rounded-xl px-1.5 py-1 text-left transition-colors enabled:hover:bg-white/10 disabled:cursor-default ${
              step.status === 'pending' ? 'opacity-60' : ''
            }`}
          >
            <StepDot step={step} size={26} />
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium">{step.label}</span>
              <span className="block truncate text-[10px] text-white/60">{step.subtitle}</span>
            </span>
          </button>
          {idx < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={`h-px min-w-3 flex-1 ${
                step.status === 'done' ? 'bg-white/70' : 'bg-white/20'
              }`}
            />
          )}
        </React.Fragment>
      ))}
    </nav>
  );
};
