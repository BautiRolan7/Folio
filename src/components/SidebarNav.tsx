import React from 'react';
import { KeyRound, Library } from 'lucide-react';
import type { WorkspaceView } from '../types/studio';

interface SidebarNavProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  hasKey: boolean;
  onOpenApiModal: () => void;
}

/** Folio logo mark (LogoFolio.svg), recolored for the black sidebar. */
const FolioLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 63.55 103.04" className={className} aria-hidden="true">
    <path fill="#fff" d="M63.13,46.75A9.34,9.34,0,0,1,60.89,51a9.35,9.35,0,0,1-3.5,3.22q-1.74,1.34-3.5,2.64c-2.07,1.52-4.16,3-6.3,4.48-.05,2.56-.19,5.12-.44,7.66a88.09,88.09,0,0,1-1.59,11.07,50,50,0,0,1-1.38,4.82,37.87,37.87,0,0,1-4,8.86c-3.44,5.11-8.44,9.37-15,9.29C17.69,103,11.89,97.05,10.5,90a51.75,51.75,0,0,1-.87-12.36,13.92,13.92,0,0,1-6-3.36A12.71,12.71,0,0,1,0,65.39c0-2.94,1.34-6.86,3.66-8.84a117.5,117.5,0,0,0,10.08-9.88q1.76-9.49,3.94-18.93A49.39,49.39,0,0,1,28.22,6.17C33.63,0,43.67-1.95,50.87,2.22c5.19,3,7.65,8.14,8,13.93a25.35,25.35,0,0,1-1.18,8.54,56.77,56.77,0,0,1-2.54,6.91,13,13,0,0,1,6.68,5.52A12.8,12.8,0,0,1,63.13,46.75Z" />
    <path fill="#000" d="M53.22,42.17a2.51,2.51,0,0,0-3.42-.9c-2.65,2-5.34,4-8.09,5.93-1.58,1.09-3.17,2.15-4.81,3.17a3,3,0,0,0-.1-.32,5.32,5.32,0,0,0-3.06-3.36c2-2.36,3.92-4.78,5.72-7.29A58.43,58.43,0,0,0,48.08,22c1.06-3.7,1.77-9-2.27-11.17-3.57-1.95-8-.5-10.54,2.38-4.18,4.78-6.56,11-8,17.16Q25,40.54,23.1,50.78c0,.2-.07.39-.11.59-1.73,1.93-3.51,3.83-5.32,5.7-2.22,2.28-4.53,4.49-7,6.55a2.5,2.5,0,1,0,3.54,3.54c2.52-2.15,4.9-4.44,7.2-6.82a155.39,155.39,0,0,0-1.83,16.92,42.7,42.7,0,0,0,.5,10c.53,2.65,1.95,5.62,5,5.74,2.74.11,5-2.25,6.35-4.33,3.81-5.66,5-13.06,5.63-19.71.29-3,.44-6,.45-9,0-1.4,0-2.8-.08-4.2a111.82,111.82,0,0,0,11.32-7.6c1.17-.86,2.34-1.74,3.49-2.63A2.58,2.58,0,0,0,53.22,42.17ZM31.77,33.3a46.25,46.25,0,0,1,3.85-11.43,23.09,23.09,0,0,1,4-6l.11-.1s0,0,0,0h0l0,0,.05,0,.17-.12.38-.21a.47.47,0,0,1,.16-.09h0l.15,0c.19,0,.37-.09.56-.12l.16,0h.13l.43,0a2.65,2.65,0,0,1,1.11.11,1.7,1.7,0,0,1,.52.32l-.08-.13a1.45,1.45,0,0,1,.18.22l-.06-.05,0,.09,0,.14h0a2.28,2.28,0,0,1,.11.45s0,.63,0,.78c0,.32,0,.64-.06,1v0a.28.28,0,0,1,0,.09c0,.12-.05.32-.05.34l-.15.75a41.43,41.43,0,0,1-4,10.25,60.09,60.09,0,0,1-3.14,5.53,81.2,81.2,0,0,1-6.23,8.14L29.5,44Q30.57,38.62,31.77,33.3ZM30,53.55a.53.53,0,0,1,.16.08s-.14,0-.16-.08a.38.38,0,0,1-.11,0l.1,0c0-.45-.33-.92,0-1.53a2.43,2.43,0,0,1,1.27-.74h.5l0,0,0,0h0a2.11,2.11,0,0,1,.35.79,8,8,0,0,1,.17.85l-.21.09-.08,0-.08,0-.32.12a6.85,6.85,0,0,1-1.32.38,2.23,2.23,0,0,1-.33,0h0Zm2.56,7.36q0,4.05-.44,8.09c-.49,5-1.51,10.94-4.05,15.69a14.56,14.56,0,0,1-1.33,2.08,6.34,6.34,0,0,1-.81.83,0,0,0,0,0,0,0,0,0,0,0,1,0,0h0l-.23.15a1.18,1.18,0,0,1-.19.11c.29.63-.06.09-.09.17s-.19,0-.08-.06a.62.62,0,0,0,.17-.11s0-.09-.07-.14-.25-.75-.32-1-.17-.78-.24-1.17l-.06-.35a.83.83,0,0,1,0-.13v.05s0,0,0-.06V85a52.8,52.8,0,0,1-.09-9A170.05,170.05,0,0,1,27,57.43a5.05,5.05,0,0,0,3.52,1.11,8.77,8.77,0,0,0,2.08-.39Q32.61,59.53,32.58,60.91Z" />
    <path fill="#000" d="M24.79,85.07v.05s0,0,0-.06Z" />
    <path fill="#000" d="M25.41,88.06c-.16,0-.19,0-.08-.06a.62.62,0,0,0,.17-.11C25.79,88.52,25.44,88,25.41,88.06Z" />
    <path fill="#000" d="M30,53.55a.38.38,0,0,1-.11,0l.1,0h0Z" />
    <path fill="#000" d="M31.84,51.24h0l0,0Z" />
    <path fill="#000" d="M39.81,15.77h0Z" />
    <path fill="#000" d="M43.75,15.61l0,.14a.43.43,0,0,1-.1-.27l-.08-.13a1.45,1.45,0,0,1,.18.22l-.06-.05Z" />
  </svg>
);

const Tooltip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-lg border border-white/15 bg-black/95 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
    {children}
  </span>
);

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeView,
  onSelectView,
  hasKey,
  onOpenApiModal,
}) => {
  const itemClass = (isActive: boolean) =>
    `relative flex h-10 w-10 items-center justify-center rounded-full transition-colors duration-150 ${
      isActive ? 'bg-[#232323] text-white' : 'text-white/85 hover:bg-white/10 hover:text-white'
    }`;

  return (
    <aside
      aria-label="Navegación principal"
      className="z-30 flex h-full w-[60px] shrink-0 flex-col items-center justify-between py-3 text-white select-none"
    >
      {/* Top: logo */}
      <button
        type="button"
        onClick={() => onSelectView('upload')}
        title="Folio"
        aria-label="Folio — inicio"
        className="flex h-10 w-10 items-center justify-center transition-opacity hover:opacity-85"
      >
        <FolioLogo className="h-8 w-auto" />
      </button>

      {/* Bottom: library + API key */}
      <div className="flex flex-col items-center gap-2">
        <div className="group relative flex items-center">
          <button
            type="button"
            onClick={() => onSelectView('library')}
            aria-label="Mi biblioteca"
            className={itemClass(activeView === 'library')}
          >
            <Library className="h-[19px] w-[19px]" strokeWidth={1.6} />
          </button>
          <Tooltip>Mi biblioteca</Tooltip>
        </div>

        <div className="group relative flex items-center">
          <button
            type="button"
            onClick={onOpenApiModal}
            aria-label="API Key Gemini"
            className={itemClass(false)}
          >
            <KeyRound className="h-[19px] w-[19px]" strokeWidth={1.6} />
            <span
              className={`absolute right-2 bottom-2 h-2 w-2 rounded-full border border-black ${
                hasKey ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
          </button>
          <Tooltip>API Key Gemini ({hasKey ? 'configurada' : 'pendiente'})</Tooltip>
        </div>
      </div>
    </aside>
  );
};
