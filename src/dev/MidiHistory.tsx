import { ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronUp, ListMusic } from 'lucide-react-native';
import { memo, useState } from 'react';
import { View } from 'react-native';
import { createStore, useStore } from 'zustand';
import type { InputEvent } from '../contracts';
import { AppText, Button, PressTarget, useTheme } from '../design';
import { Caption, Choices, ui } from '../screens/ui';
import type { Packet } from './packets';

const streams = { received: 'Received events', sent: 'Sent bytes' };
const limit = 80;

function stamp(ms: number) {
  const time = Math.floor(ms);
  return `${Math.floor(time / 60_000)}:${String(Math.floor(time / 1000) % 60).padStart(2, '0')}.${String(time % 1000).padStart(3, '0')}`;
}

// Buffer on the input path. Only the visible transcript subscribes to the lab's batched updates.
function buffer<T>(format: (item: T) => string, summarize?: (item: T) => string) {
  const pending: T[] = [];
  const rows = createStore<{ id: number; text: string; summary: string | undefined }[]>(() => []);
  let count = 0;
  return {
    rows,
    push(item: T) {
      count++;
      if (pending.length === limit) pending.shift();
      pending.push(item);
    },
    flush() {
      if (!pending.length) return;
      const offset = count - pending.length;
      const batch = pending.splice(0).map((item, i) => ({
        id: offset + i + 1, text: format(item), summary: summarize?.(item),
      }));
      rows.setState(previous => batch.reverse().concat(previous).slice(0, limit), true);
    },
    clear() {
      count = pending.length = 0;
      rows.setState([], true);
    },
  };
}

export function createMidiHistory() {
  return {
    received: buffer(({ event, source }: { event: InputEvent; source: string }) => {
      const action = event.eventType === 'pedal' ? `CC64 ${event.down ? 'down' : 'up'}`
        : `${event.eventType.toUpperCase()} ${event.noteName} ${event.midiNote} v${event.velocity}`;
      return `${stamp(event.timestampMs)} ${source} ${action}${event.channel === undefined ? '' : ` ch${event.channel + 1}`}`;
    }, ({ event }) => event.eventType === 'pedal' ? `Pedal ${event.down ? 'down' : 'up'}`
      : `${event.noteName} · ${event.eventType === 'note_on' ? `v${event.velocity}` : 'off'}`),
    sent: buffer(({ time, source, packet }: { time: number; source: string; packet: Packet }) => {
      const bytes = packet.map(value => value.toString(16).padStart(2, '0')).join(' ').toUpperCase();
      return `${stamp(time)} ${source} · ${packet.length} bytes\n${bytes}`;
    }),
  };
}

type History = ReturnType<typeof createMidiHistory>;

export const MidiMonitor = memo(function MidiMonitor({ history }: { history: History }) {
  const { colors } = useTheme();
  const last = useStore(history.received.rows, rows => rows[0]);
  const sent = useStore(history.sent.rows, rows => rows[0]?.id ?? 0);
  const total = last?.id ?? 0;
  return (
    <View style={[ui.row, { paddingHorizontal: 12, paddingVertical: 6, flexShrink: 1 }]} accessible
      accessibilityLabel={`${total} events received, ${sent} packets sent. ${last?.summary ?? 'No input'}`}>
      <ArrowDownLeft size={17} color={colors.cyan} />
      <AppText variant="caption" style={ui.numbers}>{total} in</AppText>
      <ArrowUpRight size={17} color={colors.primary} />
      <AppText variant="caption" style={ui.numbers}>{sent} sent</AppText>
      <AppText variant="label" color={last ? colors.cyan : colors.muted} numberOfLines={1}
        style={{ minWidth: 88, textAlign: 'right', flexShrink: 1 }}>{last?.summary ?? 'No input'}</AppText>
    </View>
  );
});

const Message = memo(function Message({ text, newest }: { text: string; newest: boolean }) {
  const { colors } = useTheme();
  return (
    <AppText variant="mono" selectable color={newest ? colors.primarySoft : colors.text}
      style={{ borderTopWidth: 1, borderColor: colors.divider, paddingVertical: 8 }}>{text}</AppText>
  );
});

function Transcript({ history, stream }: { history: History; stream: keyof typeof streams }) {
  const rows = useStore(history[stream].rows);
  return (
    <View style={ui.group}>
      <Caption>{stream === 'received'
        ? `Monotonic m:ss.mmm · last ${limit} decoded events. Pitch bend does not produce a note.`
        : `Monotonic m:ss.mmm · last ${limit} submitted packets in hex. Sending does not confirm receipt.`}</Caption>
      {!rows.length && <AppText variant="label">{stream === 'received' ? 'No input received yet' : 'No packets sent yet'}</AppText>}
      {rows.map(({ id, text }, i) => <Message key={id} text={text} newest={i === 0} />)}
    </View>
  );
}

export function MidiHistory({ history }: { history: History }) {
  const { colors, radii } = useTheme();
  const [open, setOpen] = useState(false);
  const [stream, setStream] = useState<keyof typeof streams>('received');
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={ui.group}>
      <PressTarget accessibilityLabel={open ? 'Collapse event history' : 'Expand event history'}
        accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        style={[ui.row, { borderRadius: radii.sm, paddingHorizontal: 12, backgroundColor: colors.backdrop }]}>
        <ListMusic size={20} color={colors.primary} />
        <AppText variant="label" style={ui.grow}>Event history</AppText>
        <Chevron size={20} color={colors.secondary} />
      </PressTarget>
      {open && (
        <>
          <Choices label="Monitor" value={stream} options={streams} onChange={setStream} />
          <Button label="Clear event history" variant="ghost" accessibilityHint="Clear received events and sent bytes." onPress={() => {
            history.received.clear();
            history.sent.clear();
          }} />
          <Transcript history={history} stream={stream} />
        </>
      )}
    </View>
  );
}
