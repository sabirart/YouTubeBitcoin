import { useEffect, useRef } from 'react';
import { AlertCircle, ClipboardPaste, Link2, RefreshCw, X } from 'lucide-react';
import { useStore } from '../store';
import { looksLikeYouTube } from '../lib/utils';
import { FORMAT_LABELS, MP3_BITRATES, PLAYLIST_CAPS, availableFormats, isAudio, parseKey, pickQuality, qualitiesFor, resolveFormat } from '../lib/quality';
import type { Format } from '../types';
import { Button, Checkbox, Select, Spinner } from './ui';

const FORMATS: Format[] = ['mp4', 'mp4best', 'webm', 'mp3', 'm4a'];

export default function Hero() {
  const { url, setUrl, analyze, analyzing, reset, toast, prefs, setPrefs, remember, setRemember, result, formats, addOpen, setAddOpen } = useStore();
  const inputRef = useRef<HTMLInputElement>(null);
  // Only formats this video really has; a saved choice it does not have falls back to one it has.
  const video = result?.type === 'video' ? result : null;
  const format = video ? resolveFormat(video, prefs.format) : prefs.format;
  const formatOptions = video?.detailed ? availableFormats(video) : FORMATS;
  const audio = isAudio(format);

  // Resolution dropdown: only real resolutions of THIS video, never a made-up list. Until they are known it is disabled.
  const want = parseKey(prefs.quality);
  const loadingFormats = analyzing || (result?.type === 'video' && formats === 'loading');
  let resolution: { options: Array<{ value: string; label: string }>; value: string; disabled: boolean; loading: boolean };
  if (loadingFormats) {
    // Choosable right away: these are wishes until the real list replaces them.
    const options = PLAYLIST_CAPS.map((c) => ({ value: c.key, label: `${c.res}p` }));
    resolution = { options, value: String(want.res), disabled: false, loading: true };
  } else if (result?.type === 'video' && formats === 'ready') {
    const list = qualitiesFor(result, format);
    const picked = pickQuality(list, want);
    resolution = list.length
      ? { options: [...list].reverse().map((q) => ({ value: q.key, label: q.badge ? `${q.label} (${q.badge})` : q.label })), value: picked!.key, disabled: false, loading: false }
      : { options: [{ value: '', label: 'No streams for this format' }], value: '', disabled: true, loading: false };
  } else if (result?.type === 'playlist') {
    const picked = pickQuality(PLAYLIST_CAPS, want)!;
    resolution = { options: PLAYLIST_CAPS.map((c) => ({ value: c.key, label: c.label })), value: picked.key, disabled: false, loading: false };
  } else if (result?.type === 'video') { // formats failed to load
    resolution = { options: [{ value: '', label: 'Unavailable' }], value: '', disabled: true, loading: false };
  } else {
    resolution = { options: [{ value: '', label: 'Paste a link first' }], value: '', disabled: true, loading: false };
  }

  // Analyze automatically shortly after the link changes (typing, pasting or autofill).
  useEffect(() => {
    const t = window.setTimeout(() => { void analyze(url); }, url.trim() ? 80 : 0);
    return () => window.clearTimeout(t);
  }, [url, analyze]);

  // Ctrl+V anywhere on the page (even when another field, dropdown or nothing is focused) pastes the link into the link box.
  // On the Home page the Add URL overlay is closed, so it opens first; elsewhere (About page, another window on top) nothing happens.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.target === inputRef.current) return; // already in the link box: normal paste
      const st = useStore.getState();
      if (!st.addOpen && (st.page !== 'home' || st.appPrompt)) return;
      const text = e.clipboardData?.getData('text')?.trim();
      if (!text) return;
      e.preventDefault();
      setUrl(text);
      if (!st.addOpen) setAddOpen(true);
      inputRef.current?.focus();
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [setUrl, setAddOpen]);

  // The link box takes focus each time the overlay opens (it replaces the old autofocus on the Home page).
  useEffect(() => {
    if (!addOpen) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [addOpen]);

  const pasteFromClipboard = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) { toast('info', 'Clipboard is empty.'); return; }
      setUrl(text);
    } catch {
      toast('info', 'Clipboard blocked. Press Ctrl+V.');
      inputRef.current?.focus();
    }
  };

  return (
    <section aria-labelledby="hero-title" className="w-full text-left">
      <h2 id="hero-title" className="text-3xl font-bold leading-[1.1] sm:text-4xl">
        Download <span className="block">YouTube Videos</span>
      </h2>
      <p className="mt-3 text-sm text-muted sm:text-base">Paste a link, choose a format and download.</p>

      <div className="relative mt-6 sm:mt-7">
        <div className="relative flex items-center">
          <Link2 className="pointer-events-none absolute left-3.5 size-[18px] text-muted" aria-hidden />
          <input
            ref={inputRef}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            inputMode="url" autoComplete="off" spellCheck={false}
            placeholder="Paste a YouTube link here"
            aria-label="YouTube link"
            className="h-11 w-full rounded-lg text-base border border-line/15 bg-surface pl-11 pr-24 text-left outline-none transition-colors placeholder:text-muted/70 focus:border-line/30"
          />
          <div className="absolute right-1.5 flex items-center gap-1">
            {analyzing && <Spinner className="mr-1 text-muted" />}
            {url ? (
              <button type="button" onClick={() => { reset(); inputRef.current?.focus(); }} aria-label="Clear link"
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-line/10 hover:text-ink">
                <X className="size-4" />
              </button>
            ) : (
              <button type="button" onClick={pasteFromClipboard} aria-label="Paste from clipboard"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted hover:bg-line/10 hover:text-ink">
                <ClipboardPaste className="size-4" aria-hidden /> Paste
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Select label="Format" value={format} loading={video?.detailed === false && formats === 'loading'} onChange={(e) => setPrefs({ format: e.target.value as Format })}>
          {formatOptions.map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
        </Select>
        {audio ? (
          format === 'mp3' ? (
            <Select label="Audio quality" value={prefs.kbps} onChange={(e) => setPrefs({ kbps: Number(e.target.value) })}>
              {MP3_BITRATES.map((k) => <option key={k} value={k}>{k} kbps{k === 128 ? ' (smaller)' : k === 320 ? ' (largest)' : ''}</option>)}
            </Select>
          ) : (
            <Select label="Audio quality" value="original" disabled onChange={() => undefined}>
              <option value="original">Original (no re-encoding)</option>
            </Select>
          )
        ) : (
          <Select label="Resolution" value={resolution.value} disabled={resolution.disabled} loading={resolution.loading}
            onChange={(e) => setPrefs({ quality: e.target.value })}>
            {resolution.options.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </Select>
        )}
      </div>
      <FormatNotice />
      <div className="mt-4 flex justify-start">
        <Checkbox checked={remember} onChange={setRemember} label="Use these settings for every download" />
      </div>
    </section>
  );
}

/** Inline messages about the list of qualities: a failed load (Download stays blocked) and a suspiciously short list. */
function FormatNotice() {
  const { result, formats, formatsError, retryFormats, prefs } = useStore();
  if (!result || result.type !== 'video') return null;
  const format = resolveFormat(result, prefs.format);
  if (isAudio(format)) return null;

  if (formats === 'error') {
    return (
      <div role="alert" className="mt-3 flex items-center gap-2 whitespace-nowrap rounded-lg border border-red-500/30 bg-red-500/10 py-1 pl-2.5 pr-1 text-xs text-red-700 dark:text-red-300">
        <AlertCircle className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate" title={formatsError ?? undefined}>Couldn’t load qualities{formatsError ? ` · ${formatsError}` : ''}</span>
        <Button size="sm" className="!h-6 shrink-0 !gap-1 !px-2 !text-xs" onClick={() => void retryFormats()}><RefreshCw className="size-3" aria-hidden /> Retry</Button>
      </div>
    );
  }
  return null;
}
