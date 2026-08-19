"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Speech-to-text for the composer mic button, built on the browser Web Speech
// API (SpeechRecognition / webkitSpeechRecognition — Chrome, Edge, Safari).
//
// Usage:
//   const voice = useDictation(setValue, () => value,
//                              locale === "ar" ? "ar-SA" : "en-US",
//                              (why) => toast.error(dictationMessage(why, locale === "ar")));
//   <button data-on={voice.listening} onClick={voice.toggle} ... />
//
// WHY THE CALLBACK CARRIES A REASON: every way this hook can refuse looks
// identical from the button (nothing happens, the mic never lights up), and the
// three causes need three different actions from the user — install a different
// browser, grant the permission they just denied, or plug a microphone in.
// Every caller used to render the same "not supported in this browser" string
// for all of them, so the single most common case (Chrome asks for the mic, the
// user hits Block) was told to switch to the browser they were already using.
//
// IMPORTANT cross-browser note: we run each recognition with continuous=false
// (ONE utterance per session) and auto-restart on `onend` while the user is
// still listening. continuous=true is unusable on Android Chrome — it re-emits
// the whole growing transcript as OVERLAPPING results every event, which made
// dictation pile up ("whatwhatwhat I…" / "عايزكعايزك تروح…"). With one clean
// utterance per session we only ever commit each finalized phrase once.

type SetText = (next: string) => void;

// Why dictation could not run. Exported so every composer can map the four
// cases to its own copy without re-deriving them from raw SpeechRecognition
// error codes.
export type DictationBlock =
  | "unsupported"  // no SpeechRecognition in this browser at all
  | "denied"       // the user (or a policy) refused microphone access
  | "no-mic"       // permission is fine; there is no usable capture device
  | "failed";      // the engine refused to start / died mid-session

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
};

// The copy for each block, shared by every composer that mounts the hook so the
// three of them cannot drift. It lives here rather than in i18n.ts because
// `unsupported` is the only case that ever had a key, and re-using that one key
// for all four is precisely the bug this replaces. The `unsupported` wording is
// carried over verbatim from i18n's voiceUnsupported so nothing regresses.
export function dictationMessage(why: DictationBlock, ar: boolean): string {
  switch (why) {
    case "denied":
      return ar
        ? "الميكروفون مرفوض. اسمح للموقع بالوصول للميكروفون من إعدادات المتصفح وجرّب تاني."
        : "Microphone access is blocked. Allow it for this site in your browser settings, then try again.";
    case "no-mic":
      return ar
        ? "مفيش ميكروفون شغّال. وصّل ميكروفون وجرّب تاني."
        : "No microphone found. Connect one and try again.";
    case "failed":
      return ar
        ? "تعذّر تشغيل الإدخال الصوتي. جرّب تاني."
        : "Voice input couldn't start. Try again.";
    default:
      return ar
        ? "الإدخال الصوتي مش مدعوم في المتصفح ده. جرّب Chrome."
        : "Voice input isn't supported in this browser. Try Chrome.";
  }
}

function getSR(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function useDictation(setText: SetText, getText: () => string, lang: string, onUnavailable?: (why: DictationBlock) => void) {
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const wantRef = useRef(false);  // does the user still want to be dictating?
  const baseRef = useRef("");     // text already committed (typed + finalized speech) + trailing space
  const langRef = useRef(lang);

  useEffect(() => { setSupported(!!getSR()); }, []);
  // Only update the ref; the Web Speech API ignores lang changes after start()
  // (and some engines throw InvalidStateError on the assignment). The next
  // auto-restarted session reads langRef.current at startSession (see below),
  // so the locale self-corrects on the next utterance without mutating a live
  // recognition object.
  useEffect(() => { langRef.current = lang; }, [lang]);

  // Read setText/getText/onUnavailable through refs so the recognition callbacks
  // (which outlive a render) always use the latest closures without re-binding.
  const setTextRef = useRef(setText); setTextRef.current = setText;
  const getTextRef = useRef(getText); getTextRef.current = getText;
  const onUnavailableRef = useRef(onUnavailable); onUnavailableRef.current = onUnavailable;

  const startSession = useCallback(() => {
    const SR = getSR();
    if (!SR) return;
    const rec = new SR();
    rec.lang = langRef.current;
    rec.continuous = false;     // one utterance per session (see note above)
    rec.interimResults = true;

    let uttFinal = "";          // finalized transcript for THIS utterance
    let uttInterim = "";        // latest interim transcript for THIS utterance
    let lastShown = "";         // last value we wrote into the field

    rec.onresult = (e: any) => {
      // Late results can arrive after the user/consumer ended the session
      // (stop() finalizes the current utterance and may deliver one more
      // onresult asynchronously). Ignore them so we don't refill a field that
      // was just cleared (e.g. after send()).
      if (!wantRef.current) return;
      // Within a non-continuous session there is a single growing result; read
      // the last one only (never concatenate the whole list — that's the
      // mobile duplication trap).
      const last = e.results[e.results.length - 1];
      const txt = last[0].transcript as string;
      if (last.isFinal) uttFinal = txt; else uttInterim = txt;
      // If the live field diverged from what we last wrote, the user edited or
      // pasted during dictation — re-anchor onto their current text so this
      // result appends instead of overwriting their edit.
      const live = getTextRef.current() ?? "";
      if (live !== lastShown) {
        baseRef.current = live.trim() ? live.replace(/\s+$/, "") + " " : "";
      }
      lastShown = baseRef.current + txt;
      setTextRef.current(lastShown);
    };

    rec.onerror = (ev: any) => {
      // no-speech / aborted are normal (onend will restart). Hard failures stop.
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed" || ev?.error === "audio-capture") {
        wantRef.current = false;
        // Pass the cause through rather than collapsing all three into one
        // message: a blocked permission is fixed in the browser's site
        // settings, a missing device is not, and neither is "your browser
        // can't do this".
        onUnavailableRef.current?.(ev.error === "audio-capture" ? "no-mic" : "denied");
        // Don't rely on onend firing after a terminal error — the spec expects
        // it but not every engine/error type guarantees it. Clear listening
        // here so the mic button can't stay stuck visually 'listening'. If onend
        // does fire afterward, setListening(false) there is an idempotent no-op.
        setListening(false);
      }
    };

    rec.onend = () => {
      // Commit this utterance's finalized text into the base, then restart for
      // the next utterance if the user hasn't tapped stop. If the engine ended
      // the session (silence/timeout) with no final result, fall back to the
      // last interim so trailing words aren't lost across the auto-restart.
      const commit = uttFinal.trim() ? uttFinal : uttInterim;
      if (commit.trim()) {
        baseRef.current = (baseRef.current + commit).replace(/\s+$/, "") + " ";
      }
      recRef.current = null;
      if (wantRef.current) {
        startSession();
      } else {
        setListening(false);
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      // start() throwing is the one failure path that produced NO signal at
      // all: the mic button flicked back off and dictation was simply over,
      // mid-sentence on the auto-restart path. It is rare (a wedged engine, a
      // second recognition already holding the device), which is exactly why an
      // unexplained dead button reads as the app being broken.
      recRef.current = null;
      wantRef.current = false;
      setListening(false);
      onUnavailableRef.current?.("failed");
    }
  }, []);

  const stop = useCallback(() => {
    wantRef.current = false;
    try { recRef.current?.stop(); } catch { /* already stopped */ }
  }, []);

  // Release the mic on unmount.
  useEffect(() => () => { wantRef.current = false; try { recRef.current?.abort(); } catch { /* noop */ } }, []);

  const toggle = useCallback(() => {
    if (!getSR()) { onUnavailableRef.current?.("unsupported"); return; }
    if (recRef.current || wantRef.current) { stop(); return; }
    // Capture whatever is already typed as the base to append onto.
    const p = getTextRef.current() ?? "";
    baseRef.current = p.trim() ? p.replace(/\s+$/, "") + " " : "";
    wantRef.current = true;
    startSession();
  }, [startSession, stop]);

  return { supported, listening, toggle, stop };
}
