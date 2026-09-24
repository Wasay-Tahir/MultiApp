import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Bot, Phone, PhoneMissed, CheckCheck, Clock, FileAudio, Headset, Loader2, Mic, Pause, Play, Receipt, Smartphone } from 'lucide-react';
import type { MessageDTO, OrderDTO } from '../../shared/types';
import { Badge } from './ui/badge';
import { cn, formatMoney, formatTime, renderWhatsAppMarkup } from '@/lib/utils';
import { ORDER_STATUS_META } from './OrderInspector';

function RichText({ text }: { text: string }) {
  return <span className="whitespace-pre-wrap break-words" dangerouslySetInnerHTML={{ __html: renderWhatsAppMarkup(text) }} />;
}

function AudioPlayer({ src, seconds, outbound }: { src: string | null; seconds: number | null; outbound: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(seconds ?? 0);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const onTime = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
    const onMeta = () => Number.isFinite(a.duration) && setDuration(a.duration);
    const onEnd = () => {
      setPlaying(false);
      setProgress(0);
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('ended', onEnd);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('ended', onEnd);
    };
  }, [src]);

  const toggle = () => {
    const a = ref.current;
    if (!a || !src) return;
    if (playing) a.pause();
    else void a.play().catch(() => setPlaying(false));
    setPlaying(!playing);
  };

  // Deterministic pseudo-waveform
  const bars = Array.from({ length: 32 }, (_, i) => 0.3 + 0.7 * Math.abs(Math.sin(i * 1.7 + (seconds ?? 3))));
  const secs = Math.round(duration || 0);

  return (
    <div className="flex min-w-[220px] items-center gap-2.5 py-1">
      {src && <audio ref={ref} src={src} preload="metadata" />}
      <button
        onClick={toggle}
        disabled={!src}
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full disabled:opacity-40',
          outbound ? 'bg-white/15 text-white' : 'bg-wa-green/20 text-wa-green',
        )}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        title={src ? undefined : 'Audio not available'}
      >
        {src ? playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" /> : <FileAudio className="size-4" />}
      </button>
      <div className="flex-1">
        <div className="flex h-7 items-center gap-[2px]">
          {bars.map((h, i) => (
            <span
              key={i}
              className={cn('w-[3px] rounded-full', i / bars.length <= progress ? 'bg-wa-green' : outbound ? 'bg-white/35' : 'bg-wa-muted/50')}
              style={{ height: `${h * 100}%` }}
            />
          ))}
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-wa-muted">
          <Mic className="size-3" />
          {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
        </div>
      </div>
    </div>
  );
}

function StatusTick({ m }: { m: MessageDTO }) {
  if (m.direction !== 'OUTBOUND') return null;
  if (m.status === 'PENDING') return <Clock className="size-3.5" />;
  if (m.status === 'FAILED') return <AlertCircle className="size-3.5 text-wa-danger" />;
  return <CheckCheck className="size-4 text-[#53bdeb]" />;
}

function OrderCard({ order, onOpen }: { order: OrderDTO; onOpen: () => void }) {
  const meta = ORDER_STATUS_META[order.status];
  const count = order.items.reduce((s, i) => s + i.quantity, 0);
  return (
    <button onClick={onOpen} className="mt-1.5 w-full rounded-lg bg-black/20 p-2.5 text-left transition-colors hover:bg-black/30">
      <div className="flex items-center gap-2">
        <div className="flex size-8 items-center justify-center rounded-lg bg-wa-green/20 text-wa-green">
          <Receipt className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">Order #{order.id.slice(-6).toUpperCase()}</div>
          <div className="text-[11px] text-wa-muted">
            {count} item{count === 1 ? '' : 's'} · {formatMoney(order.total, order.currency)}
          </div>
        </div>
        <Badge variant={meta.variant} size="sm">{meta.label}</Badge>
      </div>
    </button>
  );
}

interface Props {
  message: MessageDTO;
  order?: OrderDTO;
  onOpenOrder: () => void;
  grouped: boolean;
}

export function MessageBubble({ message: m, order, onOpenOrder, grouped }: Props) {
  if (m.sender === 'SYSTEM') {
    return (
      <div className="my-2 flex justify-center">
        <span
          className={cn(
            'max-w-[85%] rounded-lg px-3 py-1.5 text-center text-[12px] shadow',
            m.status === 'FAILED' ? 'bg-wa-danger/15 text-wa-danger' : 'bg-wa-surface text-wa-muted',
          )}
        >
          {m.text}
        </span>
      </div>
    );
  }

  if (m.type === 'CALL') {
    const missed = m.callStatus === 'MISSED' || m.callStatus === 'DECLINED';
    const secs = m.callDurationSec ?? 0;
    return (
      <div className="my-2 flex justify-center">
        <span className={cn('flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12.5px] shadow', missed ? 'bg-wa-danger/15 text-wa-danger' : m.callStatus === 'RINGING' ? 'bg-wa-warn/15 text-wa-warn' : 'bg-wa-surface text-wa-text')}>
          {missed ? <PhoneMissed className="size-4" /> : <Phone className="size-4" />}
          {m.text}
          {m.callStatus === 'ENDED' && secs > 0 && <span className="text-wa-muted">· {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>}
          <span className="text-[11px] text-wa-muted">{formatTime(m.createdAt)}</span>
        </span>
      </div>
    );
  }

  const outbound = m.direction === 'OUTBOUND';
  const senderLabel =
    m.sender === 'AI' ? (
      <span className="flex items-center gap-1 text-wa-green"><Bot className="size-3" />AI Bot</span>
    ) : m.sender === 'AGENT' ? (
      <span className="flex items-center gap-1 text-wa-warn">
        {m.agentName === 'Phone' ? <Smartphone className="size-3" /> : <Headset className="size-3" />}
        {m.agentName ?? 'Agent'}
      </span>
    ) : null;

  return (
    <div className={cn('flex animate-fade-in', outbound ? 'justify-end' : 'justify-start', grouped ? 'mt-0.5' : 'mt-2.5')}>
      <div
        className={cn(
          'relative max-w-[85%] rounded-lg px-2.5 pb-1.5 pt-1.5 text-[14.2px] leading-[19px] shadow-sm md:max-w-[65%]',
          outbound ? 'bg-wa-bubbleOut text-wa-text' : 'bg-wa-bubbleIn text-wa-text',
          !grouped && (outbound ? 'rounded-tr-none bubble-tail-out' : 'rounded-tl-none bubble-tail-in'),
          m.status === 'FAILED' && 'ring-1 ring-wa-danger/60',
        )}
      >
        {senderLabel && !grouped && <div className="mb-0.5 text-[11.5px] font-medium">{senderLabel}</div>}

        {m.type === 'AUDIO' ? (
          <>
            <AudioPlayer src={m.mediaUrl} seconds={m.mediaSeconds} outbound={outbound} />
            <div className="mt-1 border-t border-white/10 pt-1.5">
              {m.transcriptStatus === 'PENDING' && (
                <span className="flex items-center gap-1.5 text-[12px] italic text-wa-muted">
                  <Loader2 className="size-3 animate-spin" /> Transcribing voice note…
                </span>
              )}
              {m.transcriptStatus === 'DONE' && (
                <>
                  <Badge variant="info" size="sm" className="mb-1 font-mono">[Audio Transcribed]</Badge>
                  <p className="text-[13.5px] italic text-wa-text/90">“{m.transcript}”</p>
                </>
              )}
              {m.transcriptStatus === 'FAILED' && (
                <span className="flex items-center gap-1.5 text-[12px] text-wa-danger">
                  <AlertCircle className="size-3" /> Transcription failed{m.error ? `: ${m.error}` : ''}
                </span>
              )}
            </div>
          </>
        ) : (
          <RichText text={m.text ?? ''} />
        )}

        {order && <OrderCard order={order} onOpen={onOpenOrder} />}

        {m.status === 'FAILED' && m.type !== 'AUDIO' && m.error && (
          <div className="mt-1 text-[11px] text-wa-danger">Not delivered: {m.error}</div>
        )}

        <div className="float-right ml-3 mt-1 flex translate-y-0.5 items-center gap-1 text-[11px] text-wa-muted">
          {formatTime(m.createdAt)}
          <StatusTick m={m} />
        </div>
        <div className="clear-both" />
      </div>
    </div>
  );
}
