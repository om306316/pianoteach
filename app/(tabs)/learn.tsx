import { Check, LockKeyhole, Play } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { type Song } from '@/contracts';
import { AppText, Button, useTheme } from '@/design';
import { createLesson, curriculum } from '@/engine';
import { useStudio } from '@/runtime';
import { describeSong, levels, timeLabel } from '@/screens/model';
import { FocusPractice, openSong, practice, usePath } from '@/screens/pieces';
import { Caption, Heading, Meter, Page, ui } from '@/screens/ui';

function Stop({ song, index, locked, done, current, resume }: {
  song: Song; index: number; locked: boolean; done: boolean; current: boolean; resume: boolean;
}) {
  const { colors } = useTheme();
  const duration = useMemo(() => createLesson(song).millisecondsAt(describeSong(song).end), [song]);
  const accent = current ? colors.teal : done ? colors.violetText : colors.secondary;
  const level = song.metadata.difficulty;
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{
          width: 40, height: 40, alignItems: 'center', justifyContent: 'center',
          borderRadius: 20, borderWidth: 1, borderColor: accent, backgroundColor: current ? colors.teal : colors.surface,
        }}>
          {locked ? <LockKeyhole size={16} color={accent} />
            : done ? <Check size={19} color={current ? colors.bg : accent} />
              : <AppText variant="label" color={current ? colors.bg : accent}>{index + 1}</AppText>}
        </View>
        {index < curriculum.length - 1 && (
          <View style={{ width: 2, flex: 1, backgroundColor: current ? colors.teal : colors.divider }} />
        )}
      </View>
      <View style={[ui.grow, ui.group, { paddingBottom: 28 }]}>
        <Pressable
          accessibilityRole="button" accessibilityLabel={`Lesson ${index + 1}: ${song.title}. ${locked ? 'Locked' : done ? 'Complete' : 'Available'}`}
          accessibilityState={{ disabled: locked }} disabled={locked} onPress={() => openSong(song.id)}
          style={({ pressed }) => [ui.group, { minHeight: 48, opacity: pressed ? 0.72 : 1 }]}
        >
          <Caption color={accent}>
            {locked ? 'Locked' : done ? 'Complete' : current ? 'Next for you' : 'Available'}
            {level && ` · ${levels[level]}`} · {timeLabel(duration)} at tempo
          </Caption>
          <AppText color={locked ? colors.secondary : colors.text} variant="heading">{song.title}</AppText>
          <Caption>{song.metadata.objective ?? song.metadata.skills?.join(' · ')}</Caption>
        </Pressable>
        {locked ? (
          <Caption color={colors.amber}>First, complete “{curriculum[index - 1].title}”.</Caption>
        ) : current ? (
          <Button
            icon={<Play size={18} color={colors.bg} />} label={resume ? 'Continue' : done ? 'Replay' : 'Start lesson'}
            onPress={() => practice(song.id, resume ? { resume: '1' } : { mode: 'wait' })}
          />
        ) : (
          <Button label={done ? 'Replay lesson' : 'Open lesson'} variant="ghost" onPress={() => openSong(song.id)} />
        )}
      </View>
    </View>
  );
}

export default function Learn() {
  const { latest, completed, locked } = usePath();
  const recommended = useStudio(s => s.recommended);
  const count = curriculum.filter(song => completed.has(song.id)).length;
  return (
    <Page tab>
      <Heading title="Learning path" subtitle={`${count} of ${curriculum.length} lessons complete`} />
      <Meter value={count / Math.max(curriculum.length, 1)} label="Completed lessons" />
      <Caption>Finish a full lesson with at least 85% accuracy to open the next one. Isolated sections stay available for practice.</Caption>
      <FocusPractice lessonsOnly />
      <View>
        {curriculum.map((song, index) => (
          <Stop
            key={song.id} song={song} index={index} done={completed.has(song.id)} locked={locked.has(song.id)}
            current={song.id === recommended?.id} resume={latest.get(song.id)?.completed === false}
          />
        ))}
      </View>
    </Page>
  );
}
