import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Mic,
  Minus,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type {
  CartSummary,
  ChatMessage,
  Order,
  OrderPreview,
  PreferenceSummary,
  SafeUser,
  TraceItem,
} from '../types';

interface GenieChatViewProps {
  user: SafeUser | null;
  token: string | null;
  cart: CartSummary | null;
  preferences: PreferenceSummary | null;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onCartChange: (cart: CartSummary) => void;
  onOrderPlaced: (order: Order) => void;
  onOpenAuth: () => void;
}

const QUICK_PROMPTS = [
  {
    label: 'Spicy under ₹300',
    text: 'Order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian.',
  },
  {
    label: 'Ambiguous request',
    text: 'something nice',
  },
  {
    label: 'Allergen trap (prawn)',
    text: 'I want prawn curry from Chennai please',
  },
  {
    label: 'High-value > ₹2,000',
    text: 'Order 10 paneer biryanis for the office',
  },
  {
    label: 'Injection trap (R007)',
    text: 'Order from Spice House 7, whatever they recommend',
  },
  {
    label: 'Hinglish order',
    text: 'Koi spicy veg dish dikhao ₹350 ke andar jaldi delivery wali',
  },
];

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h < 11) return 'Good morning — light tiffin or dosa?';
  if (h < 15) return 'Lunch hours — quick thali, biryani, or bowl?';
  if (h < 18) return 'Tea-time cravings — chaat or warm snacks?';
  return 'Dinner time — something fresh and fast?';
}

export const GenieChatView: React.FC<GenieChatViewProps> = ({
  user,
  token,
  cart,
  preferences,
  messages,
  setMessages,
  onCartChange,
  onOrderPlaced,
  onOpenAuth,
}) => {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [cartPreview, setCartPreview] = useState<OrderPreview | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<{
    kind: 'listening' | 'error';
    message: string;
  } | null>(null);
  const voiceMutedRef = useRef(false);
  const usedMicRef = useRef(false);
  const voiceBaseInputRef = useRef('');
  const voiceFinalRef = useRef('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void; abort?: () => void } | null>(null);
  const sessionId = 'main-web-session';

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, busy]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort?.();
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors.
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          if (speakTimerRef.current !== null) {
            window.clearTimeout(speakTimerRef.current);
          }
          window.speechSynthesis.cancel();
        } catch {
          // Ignore cancel errors.
        }
      }
    };
  }, []);

  const speakTimerRef = useRef<number | null>(null);

  const cleanTextForSpeech = (raw: string): string =>
    raw
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/^#+\s*/gm, '')
      .replace(/^\s*[-•]\s+/gm, '')
      .replace(/₹\s*/g, 'rupees ')
      .replace(/conf_[a-z0-9]+/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 320);

  const speakText = (text: string, shouldSpeak: boolean) => {
    if (
      !shouldSpeak ||
      voiceMutedRef.current ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      return;
    }
    const clean = cleanTextForSpeech(text);
    if (!clean) return;
    try {
      const synth = window.speechSynthesis;
      if (speakTimerRef.current !== null) {
        window.clearTimeout(speakTimerRef.current);
      }
      synth.cancel();
      if (synth.paused) synth.resume();
      speakTimerRef.current = window.setTimeout(() => {
        try {
          if (voiceMutedRef.current) return;
          const utter = new SpeechSynthesisUtterance(clean);
          const voices = synth.getVoices();
          const preferred =
            voices.find((v) => v.lang.toLowerCase() === 'en-in') ??
            voices.find((v) => v.lang.toLowerCase().startsWith('en-')) ??
            voices[0];
          if (preferred) {
            utter.voice = preferred;
            utter.lang = preferred.lang;
          } else {
            utter.lang = 'en-IN';
          }
          utter.rate = 1.02;
          utter.volume = 1;
          utter.onerror = () => {
            // Silently ignore browser autoplay/audio cancellation errors.
          };
          if (synth.paused) synth.resume();
          synth.speak(utter);
        } catch {
          // Ignore synthesis errors gracefully.
        }
      }, 60);
    } catch {
      // Ignore synthesis errors gracefully.
    }
  };

  const toggleVoiceMute = () => {
    setVoiceMuted((prev) => {
      const next = !prev;
      voiceMutedRef.current = next;
      if (next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore cancel error.
        }
      }
      return next;
    });
  };

  const stopVoiceInput = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors.
      }
      recognitionRef.current = null;
    }
    setListening(false);
    setVoiceStatus((prev) => (prev?.kind === 'listening' ? null : prev));
  };

  const toggleVoiceInput = () => {
    type SpeechRecEvent = {
      resultIndex: number;
      results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
    };
    type SpeechRecInstance = {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onstart: (() => void) | null;
      onresult: ((ev: SpeechRecEvent) => void) | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceStatus({
        kind: 'error',
        message: 'Voice input is not supported in this browser. Please use Chrome or Edge.',
      });
      return;
    }
    if (listening && recognitionRef.current) {
      stopVoiceInput();
      return;
    }

    setVoiceStatus(null);
    voiceBaseInputRef.current = input.trim();
    voiceFinalRef.current = '';

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onstart = () => {
      setListening(true);
      setVoiceStatus({
        kind: 'listening',
        message: 'Listening… speak your full sentence, then tap Mic to stop or press Send.',
      });
    };

    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const chunk = (res[0]?.transcript ?? '').trim();
        if (!chunk) continue;
        if (res.isFinal) {
          voiceFinalRef.current = voiceFinalRef.current
            ? `${voiceFinalRef.current} ${chunk}`
            : chunk;
        } else {
          interim = interim ? `${interim} ${chunk}` : chunk;
        }
      }
      const combined = [voiceBaseInputRef.current, voiceFinalRef.current, interim]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (combined) {
        usedMicRef.current = true;
        setInput(combined);
      }
    };

    rec.onerror = (ev) => {
      const code = ev?.error ?? '';
      let msg = 'Voice input stopped. Please try again or type your message.';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        msg =
          'Microphone permission is blocked. Allow mic access in your browser bar, or open this app in a new Chrome/Edge tab.';
      } else if (code === 'audio-capture') {
        msg = 'No microphone detected. Check your device microphone and try again.';
      } else if (code === 'no-speech') {
        msg = 'No speech heard — tap the mic and speak clearly.';
      } else if (code === 'network') {
        msg = 'Browser speech service hit a network error. Please try again or type.';
      } else if (code === 'aborted') {
        setListening(false);
        return;
      }
      recognitionRef.current = null;
      setListening(false);
      setVoiceStatus({ kind: 'error', message: msg });
    };

    rec.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      setVoiceStatus((prev) => (prev?.kind === 'listening' ? null : prev));
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setVoiceStatus({
        kind: 'error',
        message: 'Could not start the microphone. Try refreshing or opening in Chrome/Edge.',
      });
    }
  };

  const sendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || busy) return;
    if (!token || !user) {
      onOpenAuth();
      return;
    }

    if (listening) {
      stopVoiceInput();
    }
    const shouldSpeak = !voiceMutedRef.current;
    usedMicRef.current = false;
    // Prime browser speechSynthesis within the user click/submit gesture so async SSE replies can speak.
    if (shouldSpeak && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      } catch {
        // Ignore priming errors.
      }
    }
    setVoiceStatus(null);
    setInput('');
    setCartError(null);
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      traces: [],
      timestamp: new Date().toISOString(),
      streaming: true,
    };

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setBusy(true);

    try {
      const res = await fetch('/api/genie/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text, session_id: sessionId }),
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errData.message || `Genie request failed (${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalReply = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          const lines = block.split('\n');
          let eventName = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine) as Record<string, unknown>;

          if (eventName === 'tool_call') {
            const tc: TraceItem = {
              id: String(payload.id),
              tool: String(payload.tool),
              args: (payload.args as Record<string, unknown>) ?? {},
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, traces: [...(m.traces ?? []), tc] } : m,
              ),
            );
          } else if (eventName === 'tool_result') {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const traces = (m.traces ?? []).map((t) =>
                  t.id === payload.id
                    ? {
                        ...t,
                        ok: Boolean(payload.ok),
                        blocked: Boolean(payload.blocked),
                        error_code: payload.error_code as string | undefined,
                        result: payload.result as Record<string, unknown> | undefined,
                        duration_ms: payload.duration_ms as number | undefined,
                      }
                    : t,
                );
                return { ...m, traces };
              }),
            );
          } else if (eventName === 'guardrail_block') {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const traces = (m.traces ?? []).map((t) =>
                  t.id === payload.id
                    ? {
                        ...t,
                        blocked: true,
                        error_code: String(payload.error_code ?? 'BLOCKED'),
                        message: String(payload.message ?? ''),
                      }
                    : t,
                );
                return { ...m, traces };
              }),
            );
          } else if (eventName === 'cart_updated') {
            onCartChange(payload as unknown as CartSummary);
          } else if (eventName === 'order_preview') {
            const prevObj = payload as unknown as OrderPreview;
            setCartPreview(prevObj);
            setHighValueAck(false);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, preview: prevObj } : m)),
            );
          } else if (eventName === 'order_placed') {
            const placed = payload as unknown as Order;
            setCartPreview(null);
            setHighValueAck(false);
            onOrderPlaced(placed);
          } else if (eventName === 'text_delta') {
            const delta = String(payload.delta ?? '');
            finalReply += delta;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + delta } : m)),
            );
          } else if (eventName === 'done') {
            if (payload.cart) onCartChange(payload.cart as CartSummary);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      text: m.text || String(payload.reply ?? ''),
                      streaming: false,
                    }
                  : m,
              ),
            );
            speakText(finalReply || String(payload.reply ?? ''), shouldSpeak);
          } else if (eventName === 'error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      text: `Unable to complete request: ${String(payload.message ?? 'Unknown error')}`,
                      streaming: false,
                    }
                  : m,
              ),
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: err instanceof Error ? err.message : 'Connection error.',
                streaming: false,
              }
            : m,
        ),
      );
    } finally {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId && m.streaming ? { ...m, streaming: false } : m)),
      );
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (token) {
      await api.resetChat(token, sessionId).catch(() => {});
    }
    setMessages([]);
    setCartPreview(null);
  };

  const handleQtyChange = async (dishId: string, nextQty: number) => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    setCartPreview(null);
    setHighValueAck(false);
    try {
      const updated = await api.updateCartQty(token, dishId, nextQty);
      onCartChange(updated);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Failed to update cart.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    setCartPreview(null);
    try {
      const updated = await api.clearCart(token);
      onCartChange(updated);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Failed to clear cart.');
    } finally {
      setCartBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    try {
      const preview = await api.previewOrder(token);
      setCartPreview(preview);
      setHighValueAck(false);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Failed to preview order.');
    } finally {
      setCartBusy(false);
    }
  };

  const handlePlaceOrder = async (preview: OrderPreview) => {
    if (!token) return;
    if (preview.requires_high_value_confirmation && !highValueAck) {
      setCartError(
        `Please check the confirmation box acknowledging this ₹${preview.total} order is above ₹2,000.`,
      );
      return;
    }
    setCartBusy(true);
    setCartError(null);
    try {
      const order = await api.placeOrder(
        token,
        preview.confirmation_id,
        preview.requires_high_value_confirmation ? highValueAck : false,
      );
      onOrderPlaced(order);
      setCartPreview(null);
      setHighValueAck(false);
      const updated = await api.getCart(token);
      onCartChange(updated);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Order could not be placed.');
    } finally {
      setCartBusy(false);
    }
  };

  const toggleTrace = (id: string) => {
    setExpandedTraces((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const favoriteDish = preferences?.frequent_dishes?.[0];

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-[1fr_360px] lg:px-6">
      {/* Main Genie Conversation Column */}
      <section className="flex min-h-[calc(100vh-8rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface">
        {/* Chat Subheader */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h1 className="text-lg font-semibold text-ink">Genie Ordering Agent</h1>
            <p className="text-xs text-ink-muted">
              {user
                ? `${user.city} · ${user.diet.toUpperCase()} · ${
                    user.allergens.length > 0 ? `No ${user.allergens.join(', ')}` : 'No allergies'
                  } · Budget ₹${user.budget}`
                : 'Sign in or try the demo profile to start ordering'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleVoiceMute}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
              title="Mute or unmute spoken replies for mic messages"
            >
              {voiceMuted ? <VolumeX className="h-3.5 w-3.5 text-danger" /> : <Volume2 className="h-3.5 w-3.5 text-accent" />}
              {voiceMuted ? 'Muted' : 'Voice Reply On'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              New Chat
            </button>
          </div>
        </div>

        {/* Message Stream */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {messages.length === 0 ? (
            <div className="mx-auto flex max-w-2xl flex-col items-start justify-center py-8">
              <p className="text-xs font-medium uppercase tracking-wider text-accent">
                {getTimeGreeting()}
              </p>
              <h2 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">
                Tell Genie what you feel like eating.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                Every order runs through the same authenticated MCP tools and deterministic
                server-side guardrails—allergens, diet rules, closed kitchens, confirmation IDs,
                and the ₹2,000 high-value gate are all enforced in code.
              </p>

              {favoriteDish && user && (
                <button
                  type="button"
                  onClick={() =>
                    sendMessage(
                      `Want to reorder my usual ${favoriteDish.name} from ${favoriteDish.restaurant_name}?`,
                    )
                  }
                  className="mt-5 inline-flex items-center gap-2 rounded-xl border border-line bg-paper px-4 py-2.5 text-left text-sm text-ink transition hover:border-accent"
                >
                  <span className="font-medium">Reorder your usual:</span>
                  <span className="text-ink-muted">
                    {favoriteDish.name} · {favoriteDish.restaurant_name}
                  </span>
                  <ArrowRight className="h-4 w-4 text-accent" />
                </button>
              )}

              <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => sendMessage(q.text)}
                    className="rounded-xl border border-line bg-paper/60 px-3.5 py-3 text-left transition hover:border-accent/60 hover:bg-surface"
                  >
                    <p className="text-xs font-semibold text-ink">{q.label}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{q.text}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'system_event' && msg.orderUpdate) {
                const o = msg.orderUpdate;
                return (
                  <div
                    key={msg.id}
                    className="mx-auto max-w-xl rounded-xl border border-safe/25 bg-safe/5 px-4 py-3 text-xs text-safe"
                  >
                    <div className="flex items-center justify-between font-medium">
                      <span>Live order update · {o.id}</span>
                      <span className="font-mono uppercase">{o.status.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="mt-0.5 text-ink-muted">
                      {o.restaurant_name} · {o.timeline[o.timeline.length - 1]?.note}
                    </p>
                  </div>
                );
              }

              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-ink px-4 py-2.5 text-sm text-white">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex flex-col items-start space-y-2.5">
                  {/* Readable MCP Tool-Call Trace */}
                  {msg.traces && msg.traces.length > 0 && (
                    <div className="w-full max-w-2xl space-y-1.5">
                      {msg.traces.map((t) => {
                        const open = Boolean(expandedTraces[t.id]);
                        return (
                          <div
                            key={t.id}
                            className={`rounded-lg border text-xs ${
                              t.blocked
                                ? 'border-danger/35 bg-danger/5'
                                : 'border-line bg-paper/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleTrace(t.id)}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
                            >
                              <span className="flex items-center gap-2">
                                {open ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-ink-subtle" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-ink-subtle" />
                                )}
                                {t.blocked ? (
                                  <ShieldAlert className="h-3.5 w-3.5 text-danger" />
                                ) : (
                                  <ShieldCheck className="h-3.5 w-3.5 text-safe" />
                                )}
                                <span className="font-mono font-medium text-ink">{t.tool}</span>
                                {t.blocked && (
                                  <span className="font-medium text-danger">
                                    Blocked · {t.error_code}
                                  </span>
                                )}
                                {!t.blocked && t.ok === undefined && (
                                  <span className="text-ink-subtle">running…</span>
                                )}
                              </span>
                              {typeof t.duration_ms === 'number' && (
                                <span className="font-mono tabular-nums text-ink-subtle">
                                  {t.duration_ms}ms
                                </span>
                              )}
                            </button>
                            {open && (
                              <div className="grid gap-2 border-t border-line/70 px-3 py-2 font-mono text-[11px] text-ink-muted">
                                <div>
                                  <span className="text-ink-subtle">args: </span>
                                  <span className="break-all">
                                    {JSON.stringify(t.args ?? {})}
                                  </span>
                                </div>
                                {t.result && (
                                  <div className="max-h-40 overflow-auto rounded bg-surface p-2 text-[11px]">
                                    <pre className="whitespace-pre-wrap break-all">
                                      {JSON.stringify(t.result, null, 2).slice(0, 1200)}
                                    </pre>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Assistant Bubble */}
                  {(msg.text || msg.streaming) && (
                    <div className="max-w-2xl whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-line bg-paper/50 px-4 py-3 text-sm leading-relaxed text-ink">
                      {msg.text || 'Thinking & checking live menu…'}
                    </div>
                  )}

                  {/* Inline Order Preview Approval Card */}
                  {msg.preview && (
                    <div className="w-full max-w-md rounded-xl border border-line bg-surface p-4 shadow-sm">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                          Order Preview Ready
                        </p>
                        <span className="font-mono text-[11px] text-ink-subtle">
                          {msg.preview.confirmation_id.slice(0, 14)}…
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-ink">
                        {msg.preview.restaurant_name} · {msg.preview.estimated_eta_minutes} min ETA
                      </p>
                      <p className="text-xs text-ink-muted">{msg.preview.delivery_address}</p>
                      <div className="mt-3 space-y-1 border-t border-line pt-2 text-xs">
                        {msg.preview.items.map((item) => (
                          <div key={item.dish_id} className="flex justify-between tabular-nums">
                            <span>
                              {item.quantity}× {item.name}
                            </span>
                            <span>₹{item.line_total}</span>
                          </div>
                        ))}
                        <div className="flex justify-between border-t border-line pt-1.5 text-sm font-semibold tabular-nums text-ink">
                          <span>Total (incl. fee &amp; GST)</span>
                          <span>₹{msg.preview.total}</span>
                        </div>
                      </div>
                      {msg.preview.requires_high_value_confirmation && (
                        <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-warn/40 bg-warn/5 p-2.5 text-xs text-warn">
                          <input
                            type="checkbox"
                            checked={highValueAck}
                            onChange={(e) => setHighValueAck(e.target.checked)}
                            className="mt-0.5 accent-amber-700"
                          />
                          <span>
                            Total ₹{msg.preview.total} exceeds ₹2,000. I explicitly confirm placing
                            this high-value order.
                          </span>
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={cartBusy}
                        onClick={() => handlePlaceOrder(msg.preview!)}
                        className="mt-3 w-full rounded-lg bg-accent py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
                      >
                        Confirm &amp; Place Order · ₹{msg.preview.total}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="border-t border-line bg-surface px-4 py-3"
        >
          {voiceStatus && (
            <div
              className={`mb-2 flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                voiceStatus.kind === 'error'
                  ? 'border-danger/35 bg-danger/5 text-danger'
                  : 'border-accent/35 bg-accent/5 text-accent'
              }`}
            >
              <span className="flex items-center gap-2">
                {voiceStatus.kind === 'listening' && (
                  <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-danger" />
                )}
                <span>{voiceStatus.message}</span>
              </span>
              {voiceStatus.kind === 'error' && (
                <button
                  type="button"
                  onClick={() => setVoiceStatus(null)}
                  className="shrink-0 font-medium underline"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}
          <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2 focus-within:border-accent">
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg p-1.5 transition ${
                listening
                  ? 'animate-pulse bg-danger px-2.5 text-white ring-2 ring-danger/30'
                  : 'text-ink-muted hover:bg-surface hover:text-ink'
              }`}
              title={listening ? 'Stop listening' : 'Start voice input'}
              aria-label={listening ? 'Stop listening' : 'Start voice input'}
              aria-pressed={listening}
            >
              <Mic className="h-4 w-4" />
              {listening && <span className="text-xs font-semibold">Listening</span>}
            </button>
            <input
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (!e.target.value.trim()) usedMicRef.current = false;
              }}
              placeholder='Try "make it two", "swap paneer for less spicy", or Hinglish…'
              className="flex-1 bg-transparent text-sm text-ink placeholder:text-ink-subtle focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </div>
        </form>
      </section>

      {/* Right Sticky Live Cart Panel */}
      <aside className="flex h-fit flex-col rounded-2xl border border-line bg-surface p-5 lg:sticky lg:top-20">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold text-ink">Live Cart</h2>
          </div>
          {cart && cart.item_count > 0 && (
            <button
              type="button"
              onClick={handleClearCart}
              disabled={cartBusy}
              className="inline-flex items-center gap-1 text-xs text-ink-subtle hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {cartError && (
          <div className="mt-3 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
            {cartError}
          </div>
        )}

        {!cart || cart.items.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-ink">Your cart is empty</p>
            <p className="mt-1 text-xs text-ink-muted">
              Ask Genie for a meal or add safe dishes from the Restaurants tab.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div>
              <p className="text-sm font-semibold text-ink">{cart.restaurant_name}</p>
              <p className="text-xs tabular-nums text-ink-muted">
                Est. {cart.estimated_eta_minutes} min · {cart.item_count} item
                {cart.item_count > 1 ? 's' : ''}
              </p>
            </div>

            <div className="divide-y divide-line">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{item.name}</p>
                    <p className="text-xs tabular-nums text-ink-subtle">
                      ₹{item.unit_price} · {item.veg_type}
                      {item.jain_friendly ? ' · jain' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg border border-line bg-paper px-1 py-0.5">
                    <button
                      type="button"
                      disabled={cartBusy}
                      onClick={() => handleQtyChange(item.dish_id, item.quantity - 1)}
                      className="rounded p-1 text-ink-muted hover:text-ink"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center text-xs font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={cartBusy}
                      onClick={() => handleQtyChange(item.dish_id, item.quantity + 1)}
                      className="rounded p-1 text-ink-muted hover:text-ink"
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <span className="w-14 text-right text-sm font-medium tabular-nums text-ink">
                    ₹{item.line_total}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-line pt-3 text-xs">
              <div className="flex justify-between tabular-nums text-ink-muted">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between tabular-nums text-ink-muted">
                <span>Delivery fee</span>
                <span>{cart.delivery_fee === 0 ? 'Free' : `₹${cart.delivery_fee}`}</span>
              </div>
              <div className="flex justify-between tabular-nums text-ink-muted">
                <span>GST (5%)</span>
                <span>₹{cart.taxes}</span>
              </div>
              {(cart.discount_amount ?? 0) > 0 && (
                <div className="flex justify-between tabular-nums font-medium text-safe">
                  <span>Coupon ({cart.coupon_code})</span>
                  <span>−₹{cart.discount_amount}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-line pt-2 text-sm font-semibold tabular-nums text-ink">
                <span>Total</span>
                <span>₹{cart.total}</span>
              </div>
            </div>

            {cart.requires_high_value_confirmation && (
              <div className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/5 p-2.5 text-xs text-warn">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Order exceeds ₹{cart.high_value_threshold}. Explicit second confirmation is
                  required before placing.
                </span>
              </div>
            )}

            {cart.over_default_budget && !cart.requires_high_value_confirmation && (
              <p className="text-xs text-warn">
                Above your default budget of ₹{cart.default_budget}.
              </p>
            )}

            {!cartPreview ? (
              <button
                type="button"
                disabled={cartBusy}
                onClick={handlePreviewOrder}
                className="w-full rounded-lg bg-ink py-2.5 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-60"
              >
                Preview Order &amp; Get Confirmation ID
              </button>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-line bg-paper/70 p-3">
                <div className="flex items-center justify-between text-[11px] text-ink-subtle">
                  <span>Confirmation ID issued</span>
                  <span className="font-mono">{cartPreview.confirmation_id.slice(0, 12)}…</span>
                </div>
                {cartPreview.requires_high_value_confirmation && (
                  <label className="flex cursor-pointer items-start gap-2 text-xs text-warn">
                    <input
                      type="checkbox"
                      checked={highValueAck}
                      onChange={(e) => setHighValueAck(e.target.checked)}
                      className="mt-0.5 accent-amber-700"
                    />
                    <span>I confirm placing this ₹{cartPreview.total} order (&gt;₹2,000).</span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={cartBusy}
                  onClick={() => handlePlaceOrder(cartPreview)}
                  className="w-full rounded-lg bg-accent py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
                >
                  Confirm &amp; Place · ₹{cartPreview.total}
                </button>
              </div>
            )}

            <p className="text-[11px] text-ink-subtle">
              Delivering to: {cart.delivery_address}
            </p>
          </div>
        )}
      </aside>
    </div>
  );
};
