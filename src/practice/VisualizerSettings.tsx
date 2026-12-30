import { BookOpen, Check, ChevronDown, ChevronUp, SlidersHorizontal, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  backgrounds, effects, handInks, lightPresets, looks, noteStyles, particleLifetime, presets,
  selectedEffect, selectedLight, selectLook, strikeLines,
  type HandInk, type Preset, type VisualizerPreferences,
} from '@/contracts';
import { AppText, Chip, PressTarget, useTheme } from '@/design';
import { handPalette } from '@/design/palette';
import { Caption, Choices, Stepper, Toggle, ui } from '@/screens/ui';

type Mode = VisualizerPreferences['mode'];
const modes = { learn: 'Learn', concert: 'Concert' };
export const qualities = { low: 'Low', medium: 'Medium', high: 'High' };
const title = (id: string) => id[0].toUpperCase() + id.slice(1);
const materials = {
  aurora: 'Aurora Glass', stardust: 'Stardust', golden: 'Golden Energy', plasma: 'Plasma',
  crystal: 'Crystal', fluid: 'Fluid', classic: 'Minimal',
};
const lighting = {
  aurora: 'Aurora', golden: 'Golden Studio', cosmic: 'Cosmic Purple',
  crystal: 'Crystal Blue', ember: 'Ember', minimal: 'Minimal',
};
const environments = {
  nebula: 'Cosmic Nebula', aurora: 'Aurora', golden: 'Golden Cosmos', ocean: 'Fluid Dream',
  neon: 'Neon Studio', minimal: 'Minimal Black', ember: 'Ember Studio',
};
const panels = { notes: 'Notes', particles: 'Particles', scene: 'Scene' };

export function VisualizerModes({ mode, onChange, live, disabled }: {
  mode: Mode; onChange: (mode: Mode) => void; live?: boolean; disabled?: boolean;
}) {
  const { colors, radii, name } = useTheme();
  return (
    <View style={[styles.modes, { backgroundColor: colors.backdrop, borderRadius: radii.pill }]}>
      {(Object.keys(modes) as Mode[]).map(key => {
        const selected = mode === key;
        const Icon = key === 'learn' ? BookOpen : Sparkles;
        const ink = !selected ? colors.secondary : key === 'learn' ? colors.primarySoft : colors.violetText;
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
  cinematic: ['M8 22L25 4M24 23L33 5M76 22L59 4M60 23L51 5', 'M39 20L42 4L45 20M8 24H76'],
  cosmic: ['M7 20Q34-2 73 10Q85 16 49 19T7 20Z', 'M43 2Q41 12 53 13Q41 14 43 26Q41 14 30 13Q41 11 43 2ZM65 3v6m-3-3h6'],
  performance: ['M13 21H75M18 25h52M22 5v10m40-8v10M50 8v9', 'M32 4v13M39 1v16M46 9v8M70 3v9m-4-4h8'],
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
        borderColor: selected ? colors.primary : name === 'contrast' ? colors.outline : colors.divider,
      }]}>
      <Svg width="100%" height={26} viewBox="0 0 88 28" accessible={false}>
        {signatures[id].map((d, i) => (
          <Path key={i} d={d} fill="none" stroke={handPalette[i ? right : left]} strokeWidth={2.1}
            strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </Svg>
      <AppText variant="label" color={selected ? colors.primarySoft : colors.text} style={styles.label}>{label}</AppText>
      {selected && (
        <View style={[styles.tick, { backgroundColor: colors.primary }]}>
          <Check color={colors.bg} size={13} strokeWidth={3} />
        </View>
      )}
    </PressTarget>
  );
}

function Swatches({ label, color, onChange, byHand }: {
  label: string; color: HandInk | 'hands'; onChange: (ink: HandInk) => void; byHand?: () => void;
}) {
  const { colors, name, radii } = useTheme();
  return (
    <View style={ui.group}>
      <AppText variant="label">{label}</AppText>
      <View style={ui.wrap}>
        {byHand && <Chip label="By hand" accessibilityLabel="Tile colour · By hand" selected={color === 'hands'} onPress={byHand} />}
        {handInks.map(ink => {
          const selected = ink === color;
          return (
            <PressTarget key={ink} accessibilityLabel={`${label} · ${title(ink)}`} accessibilityState={{ selected }}
              onPress={() => onChange(ink)} style={[ui.row, styles.swatch, {
                borderRadius: radii.pill, backgroundColor: colors.raised,
                borderColor: selected ? colors.primary : name === 'contrast' ? colors.outline : 'transparent',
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

function Options<T extends string>({ label, options, value, onChange, describe }: {
  label: string; options: readonly T[]; value: T; onChange: (id: T) => void; describe: (id: T) => string;
}) {
  return (
    <View style={ui.group}>
      <AppText variant="label">{label}</AppText>
      <View style={ui.wrap}>
        {options.map(id => <Chip key={id} label={describe(id)} selected={value === id}
          accessibilityLabel={`${label} · ${describe(id)}`} onPress={() => onChange(id)} />)}
      </View>
    </View>
  );
}

function Advanced({ value, change }: {
  value: VisualizerPreferences; change: (patch: Partial<VisualizerPreferences>) => void;
}) {
  const [panel, setPanel] = useState<keyof typeof panels>('notes');
  const effect = selectedEffect(value);
  function recolor(hand: 'left' | 'right', ink: HandInk) {
    const other = hand === 'left' ? 'right' : 'left';
    change({ [hand]: ink, [other]: ink === value[other] ? value[hand] : value[other] });
  }
  return (
    <View style={ui.stack}>
      <Options label="Customize" options={['notes', 'particles', 'scene'] as const} value={panel}
        describe={key => panels[key]} onChange={setPanel} />
      {panel === 'notes' && <>
        <Options label="Note material" options={noteStyles} value={value.style} describe={id => materials[id]}
          onChange={style => change({ style })} />
        <Swatches label="Tile colour" color={value.tileInk} onChange={tileInk => change({ tileInk })}
          byHand={() => change({ tileInk: 'hands' })} />
        <Choices label="Tile gradient" options={{ material: 'Material', duet: 'Duet', solid: 'Solid' }}
          value={value.gradient} onChange={gradient => change({ gradient })} />
        <Toggle label="Tile texture" value={value.texture} onChange={texture => change({ texture })}
          hint="Moving finishes need a textured material and Medium or High quality." />
        <Toggle label="Tile outline" value={value.outline} onChange={outline => change({ outline })}
          hint="The next target always has a marker." />
        <Stepper label="Glow" value={value.glow} min={0} max={100} step={5} suffix="%" onChange={glow => change({ glow })} />
        <Swatches label="Left hand" color={value.left} onChange={ink => recolor('left', ink)} />
        <Swatches label="Right hand" color={value.right} onChange={ink => recolor('right', ink)} />
        <Caption>Choose By hand to colour each part separately. Choosing the other hand’s colour swaps the two.</Caption>
      </>}
      {panel === 'particles' && <>
        <Options label="Impact" options={['preset', ...effects] as const} value={value.effect}
          describe={id => id === 'preset' ? `Preset (${title(looks[value.preset].effect)})` : title(id)}
          onChange={effect => change({ effect })} />
        {effect === 'none' && <Caption>Choose an impact to dissolve accepted notes.</Caption>}
        {effect !== 'none' && !value.particles && <Caption>Increase density to see sparks and fragments.</Caption>}
        <Stepper label="Density" value={value.particles} min={0} max={100} step={5} suffix="%"
          onChange={particles => change({ particles })} />
        <Stepper label="Particle speed" value={value.speed} min={50} max={200} step={10} suffix="%"
          onChange={speed => change({ speed })} />
        <Stepper label="Particle lifetime" value={particleLifetime(value)} min={200} max={1200} step={50} suffix=" ms"
          onChange={lifetimeMs => change({ lifetimeMs })} />
        {(effect === 'fluid' || value.style === 'fluid') && <Stepper label="Fluid intensity" value={value.fluid} min={0} max={100} step={5} suffix="%"
          onChange={fluid => change({ fluid })} />}
        <Stepper label="Edge shimmer period" value={value.dissolveMs} min={200} max={1200} step={100} suffix=" ms"
          onChange={dissolveMs => change({ dissolveMs })} />
        <Stepper label="Trail" value={value.trail} min={0} max={100} step={5} suffix="%"
          onChange={trail => change({ trail, lifetimeMs: particleLifetime(value) })} />
        <Caption>Shimmer and particle controls change the light at the keys. Each tile lasts for its written note.</Caption>
      </>}
      {panel === 'scene' && <>
        <Options label="Background" options={backgrounds} value={value.background} describe={id => environments[id]}
          onChange={background => change({ background })} />
        <Options label="Strike line" options={strikeLines} value={value.strikeLine} describe={title}
          onChange={strikeLine => change({ strikeLine })} />
        <Options label="Lighting" options={lightPresets} value={selectedLight(value)} describe={id => lighting[id]}
          onChange={lightPreset => change({ lightPreset })} />
        <Toggle label="Perspective" value={value.perspective} onChange={perspective => change({ perspective })}
          hint="Tilt the roll toward the keyboard. The preset sets the angle; the landing pitch stays fixed." />
        <Toggle label="Keyboard lighting" value={value.lighting} onChange={lighting => change({ lighting })}
          hint="Correct notes stay marked even with lighting off." />
        <Stepper label="Animation intensity" value={value.intensity} min={0} max={100} step={10} suffix="%"
          onChange={intensity => change({ intensity })} />
        <Caption>At 0% the effects are static. Note timing stays visible.</Caption>
        <Choices label="Quality" options={qualities} value={value.quality} onChange={quality => change({ quality })} />
      </>}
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
        <SlidersHorizontal size={18} color={colors.primarySoft} />
        <View style={ui.grow}>
          <AppText variant="label">Advanced</AppText>
          <Caption>{materials[value.style]} · {environments[value.background]} · {title(selectedEffect(value))}</Caption>
        </View>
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
  disclosure: { paddingHorizontal: 12, paddingVertical: 10 },
});
