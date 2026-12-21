"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

type ConfirmOptions = { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean };
type ConfirmRequest = { message: string; options: ConfirmOptions; resolve: (value: boolean) => void };
const AppConfirmContext = createContext<((message: string, options?: ConfirmOptions) => Promise<boolean>) | null>(null);

export function AppConfirmProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirmAction = useCallback((message: string, options: ConfirmOptions = {}) => new Promise<boolean>((resolve) => {
    resolverRef.current?.(false);
    resolverRef.current = resolve;
    setRequest({ message, options, resolve });
  }), []);

  const settle = useCallback((value: boolean) => {
    resolverRef.current?.(value);
    resolverRef.current = null;
    setRequest(null);
  }, []);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') settle(false);
      if (event.key === 'Enter') settle(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request, settle]);

  return (
    <AppConfirmContext.Provider value={confirmAction}>
      {children}
      {request && (
        <div role="presentation" onClick={() => settle(false)} style={{ position: 'fixed', inset: 0, zIndex: 2147483000, display: 'grid', placeItems: 'center', padding: 22, background: 'rgba(3, 6, 22, .76)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="app-confirm-title" aria-describedby="app-confirm-message" onClick={(event) => event.stopPropagation()} style={{ width: 'min(100%, 340px)', padding: 20, borderRadius: 22, background: 'linear-gradient(145deg, rgba(17, 25, 55, .98), rgba(31, 24, 66, .98))', border: '1px solid transparent', boxShadow: '0 18px 60px rgba(0,0,0,.48), 0 0 0 1px rgba(128,98,232,.38), 0 0 26px rgba(40,185,232,.12)', color: '#f8fafc', animation: 'appConfirmIn .18s ease-out' }}>
            <div aria-hidden="true" style={{ width: 42, height: 4, borderRadius: 8, marginBottom: 17, background: 'linear-gradient(90deg,#28b9e8,#8062e8,#a44fe7)' }} />
            <h2 id="app-confirm-title" style={{ margin: '0 0 9px', fontSize: 17, fontWeight: 800, letterSpacing: '.1px' }}>{request.options.title || 'Təsdiq'}</h2>
            <p id="app-confirm-message" style={{ margin: 0, color: '#d5d9ef', fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{request.message}</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 22 }}>
              <button type="button" onClick={() => settle(false)} style={{ flex: 1, minHeight: 42, borderRadius: 13, border: '1px solid rgba(165,177,211,.24)', background: 'rgba(255,255,255,.06)', color: '#e2e8f0', fontSize: 13, fontWeight: 700 }}>{request.options.cancelLabel || 'Ləğv et'}</button>
              <button type="button" onClick={() => settle(true)} style={{ flex: 1, minHeight: 42, borderRadius: 13, border: 0, background: request.options.danger ? 'linear-gradient(110deg,#e34d68,#b83259)' : 'linear-gradient(110deg,#28b9e8,#8062e8 58%,#a44fe7)', color: '#fff', fontSize: 13, fontWeight: 800, boxShadow: '0 5px 18px rgba(88,91,210,.28)' }}>{request.options.confirmLabel || 'Təsdiqlə'}</button>
            </div>
          </section>
          <style>{'@keyframes appConfirmIn { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: translateY(0) scale(1); } }'}</style>
        </div>
      )}
    </AppConfirmContext.Provider>
  );
}

export function useAppConfirm() {
  const value = useContext(AppConfirmContext);
  if (!value) throw new Error('useAppConfirm must be used inside AppConfirmProvider');
  return value;
}
