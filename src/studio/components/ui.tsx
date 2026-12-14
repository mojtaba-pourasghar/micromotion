import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { fileToBase64 } from '../api';

type ToastFn = (msg: string, err?: boolean) => void;
const ToastCtx = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [t, setT] = useState<{ msg: string; err: boolean } | null>(null);
  const timer = useRef<number>();
  const show = useCallback<ToastFn>((msg, err = false) => { setT({ msg, err }); clearTimeout(timer.current); timer.current = window.setTimeout(() => setT(null), err ? 6000 : 2800); }, []);
  return <ToastCtx.Provider value={show}>{children}{t && <div className={'toast' + (t.err ? ' err' : '')}>{t.msg}</div>}</ToastCtx.Provider>;
}

/** run an async action with toast-on-error and a busy flag */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async <T,>(name: string, fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(name);
    try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { toast((e as Error).message, true); return undefined; } finally { setBusy(null); }
  }, [toast]);
  return { busy, run };
}

export interface Picked { name: string; mime: string; data: string; file: File }
export function Drop({ accept, onFiles, children, multiple = false }: { accept: string; onFiles: (f: Picked[]) => void; children: React.ReactNode; multiple?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const handle = async (files: FileList | null) => {
    if (!files?.length) return;
    const out: Picked[] = [];
    for (const f of Array.from(files)) out.push({ name: f.name.replace(/\.[^.]+$/, ''), mime: f.type || 'application/octet-stream', data: await fileToBase64(f), file: f });
    onFiles(out);
  };
  return (
    <div className={'drop' + (over ? ' over' : '')} onClick={() => ref.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void handle(e.dataTransfer.files); }}>
      <input ref={ref} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => { void handle(e.target.files); e.target.value = ''; }} />
      {children}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="seg">{options.map(([v, l]) => <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Progress({ value, label }: { value: number; label?: string }) {
  return <div className="col" style={{ gap: 4 }}><div className="progress"><i style={{ width: `${Math.round(value * 100)}%` }} /></div>{label && <div className="small muted">{label}</div>}</div>;
}

export function PaletteBar({ colors }: { colors: string[] }) {
  return <div className="palette">{colors.map((c, i) => <i key={i} style={{ background: c }} />)}</div>;
}

export const fa = (n: number | string) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
export const fmtTime = (t: number) => { const m = Math.floor(t / 60), s = Math.floor(t % 60), f = Math.floor((t % 1) * 30); return `${m}:${String(s).padStart(2, '0')}.${String(f).padStart(2, '0')}`; };
export const fmtSize = (b: number) => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.ceil(b / 1e3) + ' KB';
