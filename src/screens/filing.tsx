import { router } from 'expo-router';
import { FolderInput } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { midiCategorySchema, type Difficulty, type Song } from '@/contracts';
import { AppText, Button, Chip, useTheme } from '@/design';
import { midiCategories, primaryLabel } from '@/import/privateMidi';
import { analyzeMidi } from '@/music';
import { fileableShelves, filedShelves, findCatalogueSong, linkedSongId, suggestedFiling, withFiledShelves } from '@/repertoire';
import { studio } from '@/runtime';
import { levels } from './model';
import { Caption, Choices, ErrorNotice, Section, ui, useAction } from './ui';

const titles = new Map(fileableShelves.map(shelf => [shelf.id, shelf.title]));
const names = (ids: readonly string[]) => ids.map(id => titles.get(id)).join(' and ');

export function PrivateSuggestions({ song }: { song: Song }) {
  const [editing, setEditing] = useState(false);
  const { busy, run, error } = useAction();
  const analysis = useMemo(() => editing ? analyzeMidi(song) : undefined, [editing, song]);
  function save(tracks: Song['tracks'], difficulty?: Difficulty) {
    return run(async () => {
      const revised = { ...song, tracks };
      const estimate = analyzeMidi(revised).difficulty;
      await studio.saveSong({ ...revised, metadata: {
        ...song.metadata, difficulty: difficulty ?? estimate, difficultyReview: { estimate, source: difficulty ? 'learner' : 'auto' },
      } });
    });
  }
  const chosen = song.metadata.difficultyReview?.source === 'learner' ? song.metadata.difficulty : undefined;
  return (
    <Section>
      <Button label={editing ? 'Done editing' : 'Edit hands and difficulty'} variant="secondary"
        disabled={busy} onPress={() => setEditing(!editing)} />
      {analysis && (
        <>
          <Caption>Suggestions are estimates. Your choices save on this device and leave the original file unchanged.</Caption>
          <Choices label="Practice difficulty" options={{ auto: `Auto · ${levels[analysis.difficulty]}`, ...levels }}
            value={chosen ?? 'auto'} disabled={busy} onChange={value => save(song.tracks, value === 'auto' ? undefined : value)} />
          {analysis.tracks.filter(t => t.noteCount).map(report => {
            const part = song.tracks.find(t => t.id === report.trackId)!;
            const suggestion = report.handSource === 'estimated' ? ` · ${report.suggestedHand} suggested` : '';
            return (
              <View key={part.id} style={ui.group}>
                <Caption>{part.name} · {part.id}{suggestion}</Caption>
                <View style={ui.wrap}>
                  {(['left', 'right', undefined] as const).map(hand => (
                    <Chip key={hand ?? 'none'} label={`${hand === 'left' ? 'Left' : hand === 'right' ? 'Right' : 'Unassigned'} · ${part.id}`}
                      selected={part.hand === hand} disabled={busy || part.hand === hand}
                      onPress={() => save(song.tracks.map(t => t === part ? { ...t, hand } : t), chosen)} />
                  ))}
                </View>
              </View>
            );
          })}
          <ErrorNotice error={error} />
        </>
      )}
    </Section>
  );
}

export function ShelfPicker({ value, onChange, disabled, suggestion }: {
  value: readonly string[]; onChange: (ids: string[]) => void; disabled?: boolean; suggestion?: ReturnType<typeof suggestedFiling>;
}) {
  const { colors } = useTheme();
  const missing = suggestion?.shelves.filter(id => !value.includes(id)) ?? [];
  return (
    <View style={ui.group}>
      <AppText variant="heading">Library categories</AppText>
      <Caption>Show this piece on Home and in Library under the categories you choose. It stays private on this device; no licence details are needed.</Caption>
      {suggestion && missing.length > 0 && (
        <Button label={`File in ${names(missing)}`} variant="secondary" disabled={disabled}
          accessibilityLabel={missing.length === 1 ? `File in ${names(missing)} (suggestion)` : undefined}
          accessibilityHint={`This looks like ${suggestion.song.title}`} icon={<FolderInput size={17} color={colors.text} />}
          onPress={() => onChange([...value, ...missing])} />
      )}
      <View style={ui.wrap}>
        {fileableShelves.map(shelf => (
          <Chip key={shelf.id} label={shelf.title} accessibilityLabel={`File in ${shelf.title}`} selected={value.includes(shelf.id)}
            disabled={disabled} onPress={() => onChange(value.includes(shelf.id)
              ? value.filter(id => id !== shelf.id) : [...value, shelf.id])} />
        ))}
      </View>
    </View>
  );
}

// Piece details for the learner's own saved music: file it, and jump to where it now appears.
export function FileInLibrary({ song }: { song: Song }) {
  const { busy, run, error } = useAction();
  const [choosing, setChoosing] = useState(false);
  const value = filedShelves(song);
  const suggestion = useMemo(() => suggestedFiling(song), [song]);
  const linked = findCatalogueSong(linkedSongId(song));
  return (
    <Section>
      {song.metadata.primaryCategory && (
        <View style={ui.group}>
          <AppText variant="heading">Primary category · {primaryLabel(song)}</AppText>
          <Caption>Choose one category for browsing your MIDI. This won’t change the shelves below.</Caption>
          <Button label={choosing ? 'Close categories' : 'Change primary category'} variant="secondary"
            disabled={busy} onPress={() => setChoosing(!choosing)} />
          {choosing && (
            <View style={ui.wrap}>
              {midiCategorySchema.options.map(category => (
                <Chip key={category} label={midiCategories[category]} accessibilityLabel={`Set primary category to ${midiCategories[category]}`}
                  selected={song.metadata.primaryCategory === category} disabled={busy}
                  onPress={() => run(async () => {
                    await studio.saveSong({ ...song, metadata: { ...song.metadata, primaryCategory: category, categorySuggested: false } });
                    setChoosing(false);
                  })} />
              ))}
            </View>
          )}
        </View>
      )}
      <ShelfPicker value={value} disabled={busy} suggestion={suggestion}
        onChange={ids => run(() => studio.saveSong(withFiledShelves(song, ids)))} />
      {linked && <Caption>It also appears with {linked.title} in that song’s categories.</Caption>}
      {value.length > 0 && (
        <View style={ui.wrap}>
          {value.map(id => <Button key={id} label={`Open ${titles.get(id)}`} variant="ghost"
            onPress={() => router.push({ pathname: '/collection', params: { id } })} />)}
        </View>
      )}
      <ErrorNotice error={error} />
    </Section>
  );
}
