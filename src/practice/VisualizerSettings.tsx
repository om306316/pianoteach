import { BookOpen, Check, ChevronDown, ChevronUp, SlidersHorizontal, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  backgrounds, handInks, looks, noteStyles, presets, selectLook,
  type HandInk, type Preset, type VisualizerPreferences,
} from '@/contracts';
import { AppText, Chip, PressTarget, useTheme } from '@/design';
import { handPalette } from '@/design/palette';
import { Caption, Choices, Stepper, Toggle, ui } from '@/screens/ui';

type Mode = VisualizerPreferences['mode'];
const modes = { learn: 'Learn', concert: 'Concert' };
const qualities = { low: 'Low', medium: 'Medium', high: 'High' };
const title = (id: string) => id[0].toUpperCase() + id.slice(1);

export function VisualizerModes({ mode, onChange, live, disabled }: {
  mode: Mode; onChange: (mode: Mode) => void; live?: boolean; disabled?: boolean;
}) {
  const { colors, radii, name } = useTheme();
  return (
    <View style={[styles.modes, { backgroundColor: colors.backdrop, borderRadius: radii.pill }]}>
      {(Object.keys(modes) as Mode[]).map(key => {
        const selected = mode === key;
        const Icon = key === 'learn' ? BookOpen : Sparkles;
        const ink = !selected ? colors.secondary : key === 'learn' ? colors.tealSoft : colors.violetText;
        return (
          <PressTarget key={key} accessibilityLabel={live && !selected ? `Switch to ${modes[key]}` : modes[key]}
            accessibilityState={{ selected, disabled }} disabled={disabled}
            onPress={() => { if (!selected) onChange(key); }}
            style={[ui.row, styles.mode, {
              borderRadius: radii.pill, borderColor: selected ? ink : name === 'contrast' ? colors.outline : 'transparent',
              backgroundColor: selected ? colors.elevated : colors.backdrop,
            }]}>
            {!live && <Icon size={18} color={ink} />}
            <AppText variant={live ? 'caption' : 'label'} color={ink} style={styles.label}>{modes[key]}</AppText>
            {selected && <View style={[styles.indicator, { backgroundColor: ink }]} />}
          </PressTarget>
        );
      })}
    </View>
  );
}

// Static two-ink signatures leave the live rendering budget to the single preview.
const signatures: Record<Preset, [string, string]> = {
  stardust: ['M9 16h8m-4-4v8M31 3v7m-3-4h6M64 18v6m-3-3h6', 'M44 2Q45 13 55 14Q45 15 44 26Q43 15 33 14Q43 13 44 2ZM72 5v8m-4-4h8'],
  golden: ['M14 18L25 4l3 12ZM34 12l6 13-12-4ZM62 16l12-5-5 11Z', 'M38 3l17 4-9 12ZM59 3l7 4-11 5ZM51 23l5-5 4 6Z'],
  crystal: ['M10 14L18 6l8 8-8 8ZM62 14l8-8 8 8-8 8Z', 'M32 10l6-7h12l6 7-12 15ZM32 10h24M38 3l6 22 6-22'],
  aurora: ['M4 17Q21-4 40 14T84 8M4 22Q21 1 40 19T84 13', 'M6 14Q23 34 44 13T82 16M8 9Q23 29 44 8T80 11'],
  plasma: ['M6 14h14l6-6 3 10 3-4h4M52 14h4l3-5 4 10 4-5h15', 'M46 2L35 16h8l-2 10 12-15h-9Z'],
  ember: ['M21 20q-4-4 1-12M28 17q-3-5 4-10M58 20q5-5 2-9M68 15l2-7', 'M43 2Q58 14 49 23Q42 29 36 21Q33 16 39 10L41 15Q46 9 43 2Z'],
  fluid: ['M4 15Q14 1 25 15T46 15T67 15T84 15', 'M4 9Q14-5 25 9T46 9T67 9T84 9M6 21Q14 12 25 21T46 21T67 21T82 21'],
  classic: ['M16 4v11M26 9v12M36 3v10M16 25h20', 'M46 12v8M56 7v10M66 4v8M46 25h20'],
  minimal: ['M20 14h18', 'M50 14h18'],
};

function LookCard({ id, selected, width, onPress }: { id: Preset; selected: boolean; width: number; onPress: () => void }) {
  const { colors, name, radii } = useTheme();
  const { left, right, label } = looks[id];
  return (
    <PressTarget accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress}
      style={[styles.card, {
        flexBasis: width, borderRadius: radii.sm,
        backgroundColor: selected ? colors.elevated : colors.backdrop,
        borderColor: selected ? colors.teal : name === 'contrast' ? colors.outline : colors.divider,
      }]}>
      <Svg width="100%" height={26} viewBox="0 0 88 28" accessible={false}>
        {signatures[id].map((d, i) => (
          <Path key={i} d={d} fill="none" stroke={handPalette[i ? right : left]} strokeWidth={2.1}
            strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </Svg>
      <AppText variant="label" color={selected ? colors.tealSoft : colors.text} style={styles.label}>{label}</AppText>
      {selected && (
        <View style={[styles.tick, { backgroundColor: colors.teal }]}>
          <Check color={colors.bg} size={13} strokeWidth={3} />
        </View>
      )}
    </PressTarget>
  );
}

function Swatches({ label, color, onChange }: { label: string; color: HandInk; onChange: (ink: HandInk) => void }) {
  const { colors, name, radii } = useTheme();
  return (
    <View style={ui.group}>
      <AppText variant="label">{label}</AppText>
      <View style={ui.wrap}>
        {handInks.map(ink => {
          const selected = ink === color;
          return (
            <PressTarget key={ink} accessibilityLabel={`${label} · ${title(ink)}`} accessibilityState={{ selected }}
              onPress={() => onChange(ink)} style={[ui.row, styles.swatch, {
                borderRadius: radii.pill, backgroundColor: colors.raised,
                borderColor: selected ? colors.teal : name === 'contrast' ? colors.outline : 'transparent',
              }]}>
              <View style={[styles.ink, { backgroundColor: handPalette[ink] }]}>
                {selected && <Check color={colors.bg} size={14} strokeWidth={3} />}
              </View>
              <AppText variant="label" style={styles.label}>{title(ink)}</AppText>
            </PressTarget>
          );
        })}
      </View>
    </View>
  );
}

function Advanced({ value, change }: {
  value: VisualizerPreferences; change: (patch: Partial<VisualizerPreferences>) => void;
}) {
  function recolor(hand: 'left' | 'right', ink: HandInk) {
    const other = hand === 'left' ? 'right' : 'left';
    change({ [hand]: ink, [other]: ink === value[other] ? value[hand] : value[other] });
  }
  return (
    <View style={ui.sections}>
      {(['style', 'background'] as const).map(field => {
        const label = field === 'style' ? 'Note material' : 'Background';
        return (
          <View key={field} style={ui.group}>
            <AppText variant="label">{label}</AppText>
            <View style={ui.wrap}>
              {(field === 'style' ? noteStyles : backgrounds).map(option => (
                <Chip key={option} label={title(option)} selected={value[field] === option}
                  accessibilityLabel={`${label} · ${title(option)}`} onPress={() => change({ [field]: option })} />
              ))}
            </View>
          </View>
        );
      })}
      <View style={ui.group}>
        <Toggle label="Perspective" value={value.perspective} onChange={perspective => change({ perspective })} />
        <Stepper label="Glow" value={value.glow} min={0} max={100} step={5} suffix="%" onChange={glow => change({ glow })} />
        <Stepper label="Particles" value={value.particles} min={0} max={100} step={5} suffix="%"
          onChange={particles => change({ particles })} />
        <Stepper label="Dissolve time" value={value.dissolveMs} min={200} max={1200} step={100} suffix=" ms"
          onChange={dissolveMs => change({ dissolveMs })} />
        <Caption>{looks[value.preset].effect === 'none'
          ? `${looks[value.preset].label} has no particle burst. Choose another preset to see one.`
          : 'Shorter times make notes dissolve faster.'}</Caption>
        <Stepper label="Trail" value={value.trail} min={0} max={100} step={5} suffix="%" onChange={trail => change({ trail })} />
      </View>
      <View style={ui.stack}>
        <Toggle label="Keyboard lighting" value={value.lighting} onChange={lighting => change({ lighting })}
          hint="Correct notes stay marked even with lighting off." />
        <Swatches label="Left hand" color={value.left} onChange={ink => recolor('left', ink)} />
        <Swatches label="Right hand" color={value.right} onChange={ink => recolor('right', ink)} />
        <Caption>Choosing the other hand’s colour swaps the two.</Caption>
      </View>
      <View style={ui.group}>
        <Stepper label="Animation intensity" value={value.intensity} min={0} max={100} step={10} suffix="%"
          onChange={intensity => change({ intensity })} />
        <Caption>At 0% the effects are static. Note timing stays visible.</Caption>
        <Choices label="Quality" options={qualities} value={value.quality} onChange={quality => change({ quality })} />
      </View>
    </View>
  );
}

export function VisualizerSettings({ value, onChange }: {
  value: VisualizerPreferences; onChange: (value: VisualizerPreferences) => void;
}) {
  const { colors, motion, name, radii } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const overrides = [
    motion === 'reduced' && 'Reduced motion', motion === 'low' && 'Low effects', name === 'contrast' && 'High contrast',
  ].filter(Boolean).join(' · ');
  const limits = overrides ? `${overrides}: Learn visuals take priority. Your Concert choices are kept.`
    : value.intensity === 0 ? 'Effects are static at 0% intensity.'
    : value.quality === 'low' ? 'Low quality uses a still background and fewer particles.' : null;
  return (
    <View style={ui.group}>
      <VisualizerModes mode={value.mode} onChange={mode => onChange({ ...value, mode })} />
      {limits ? <Caption color={colors.amber}>{limits}</Caption> : null}
      <Caption>{value.mode === 'learn' ? 'Choose a look or adjust settings to preview Concert.' : 'Concert presets'}</Caption>
      <View style={[ui.wrap, styles.gallery]}>
        {presets.map(id => (
          <LookCard key={id} id={id} selected={value.mode === 'concert' && id === value.preset} width={118 * Math.max(1, fontScale)}
            onPress={() => onChange(selectLook(id, value.quality))} />
        ))}
      </View>
      <PressTarget accessibilityLabel="Advanced" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
        style={[ui.row, styles.disclosure, { backgroundColor: colors.raised, borderRadius: radii.sm }]}>
        <SlidersHorizontal size={18} color={colors.tealSoft} />
        <AppText variant="label" style={ui.grow}>Advanced</AppText>
        <Chevron size={20} color={colors.secondary} />
      </PressTarget>
      {expanded && <Advanced value={value} change={patch => onChange({ ...value, ...patch, mode: 'concert' })} />}
    </View>
  );
}

const styles = StyleSheet.create({
  modes: { flexDirection: 'row' },
  mode: { flex: 1, justifyContent: 'center', borderWidth: 1, paddingVertical: 6 },
  indicator: { position: 'absolute', bottom: 3, width: 16, height: 2, borderRadius: 1 },
  label: { textAlign: 'center', flexShrink: 1 },
  gallery: { alignItems: 'stretch' },
  card: { flexGrow: 1, flexShrink: 1, borderWidth: 1, padding: 6, gap: 2, justifyContent: 'center' },
  tick: { position: 'absolute', right: 5, top: 5, padding: 2, borderRadius: 10 },
  swatch: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  ink: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  disclosure: { paddingHorizontal: 12 },
});
