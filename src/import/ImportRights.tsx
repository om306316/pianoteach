import { Link2, Link2Off } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, CoverArt, useTheme } from '../design';
import { catalogue, findCatalogueSong, levelLabel, type CatalogueSong, type HandMode } from '../repertoire/catalogue';
import { motifFor } from '../repertoire/shelves';
import { Caption, Choices, Field, SectionHeader, Toggle, ui } from '../screens/ui';
import type { RightsDraft } from './provenance';

const rights = {
  unknown: 'Not sure', own_arrangement: 'I arranged it', purchased_or_licensed: 'Bought or licensed',
  permission: 'Arranger’s permission', public_domain: 'Public domain',
};
const permissions = { unknown: 'Unknown', yes: 'Allowed', no: 'Not allowed' };

export function ImportRights({ draft, midi, handMode, suggestion, disabled, onChange }: {
  draft: RightsDraft; midi?: boolean; handMode?: HandMode; suggestion?: CatalogueSong; disabled?: boolean; onChange: (draft: RightsDraft) => void;
}) {
  const { colors } = useTheme();
  const linked = findCatalogueSong(draft.catalogueSongId);
  const [open, setOpen] = useState(!!linked || !!midi);
  const expanded = open || !!linked;
  const levels = { none: 'Not set', ...Object.fromEntries(catalogue.levels.map(({ level }) =>
    [String(level), `Level ${level} · ${levelLabel(level, handMode)}`])) };
  const set = (patch: Partial<RightsDraft>) => onChange({ ...draft, ...patch });
  return (
    <View style={ui.stack}>
      <SectionHeader title="Source and rights" subtitle="Saved scores stay local. Offline PDF pairing sends nothing; only approved page images go to your chosen recognition host." />
      {midi && (
        <View style={ui.label}>
          <Caption>Record the licence and credit for this file. Personal permission is not a verified licence or permission to redistribute.</Caption>
          {(!draft.composer.trim() || !draft.arranger.trim() || !draft.license.trim() || !draft.attribution.trim()) && (
            <Caption color={colors.amber}>Missing author, arranger, licence or credit details stay unknown. Check the source rather than guessing.</Caption>
          )}
          <Caption>The private MIDI copy is not synced or backed up. A second copy of the same file is not saved.</Caption>
        </View>
      )}
      {linked ? (
        <View style={[ui.row, { gap: 12 }]}>
          <CoverArt motif={motifFor(linked)} seed={linked.id} size={48} />
          <View style={[ui.grow, ui.label]}>
            <AppText variant="label">Arrangement of {linked.title}</AppText>
            <Caption>It will appear on that song’s page as your own arrangement.</Caption>
          </View>
          <Button label="Unlink" variant="ghost" disabled={disabled} accessibilityLabel={`Unlink from ${linked.title}`}
            icon={<Link2Off size={17} color={colors.primarySoft} />}
            onPress={() => set({ catalogueSongId: undefined, level: undefined })} />
        </View>
      ) : suggestion && (
        <View style={ui.group}>
          <Caption>This looks like {suggestion.title}{suggestion.composer ? ` by ${suggestion.composer}` : ''}.</Caption>
          <Button label={`Link to ${suggestion.title}`} variant="secondary" disabled={disabled}
            icon={<Link2 size={17} color={colors.text} />}
            onPress={() => { setOpen(true); set({ catalogueSongId: suggestion.id }); }} />
        </View>
      )}
      {!expanded && (
        <Button label="Record source and rights" variant="ghost" disabled={disabled} onPress={() => setOpen(true)} />
      )}
      {expanded && (
        <>
          <Choices label="Your right to use it" options={rights} value={draft.rights} disabled={disabled}
            onChange={value => set({ rights: value, personalUseAttested: value === 'unknown' ? false : draft.personalUseAttested })} />
          {linked && (
            <>
              <Field label="Arrangement name" placeholder="For example, Easy right hand" value={draft.arrangementTitle}
                maxLength={512} editable={!disabled} onChangeText={arrangementTitle => set({ arrangementTitle })} />
              <Choices label="Repertoire level" options={levels} value={draft.level ? String(draft.level) : 'none'} disabled={disabled}
                onChange={value => set({ level: value === 'none' ? undefined : Number(value) })} />
            </>
          )}
          <Field label="Composer" value={draft.composer} maxLength={512} editable={!disabled} onChangeText={composer => set({ composer })} />
          <Field label="Arranger" value={draft.arranger} maxLength={512} editable={!disabled} onChangeText={arranger => set({ arranger })} />
          <Field label="Source link" placeholder="Where you got the file" value={draft.sourceUrl} maxLength={2048}
            autoCapitalize="none" autoCorrect={false} keyboardType="url" editable={!disabled} onChangeText={sourceUrl => set({ sourceUrl })} />
          <Field label="Publisher or repository" value={draft.repository} maxLength={512} editable={!disabled}
            onChangeText={repository => set({ repository })} />
          <Field label="Licence" placeholder="For example, CC BY 4.0 or personal licence" value={draft.license} maxLength={512}
            editable={!disabled} onChangeText={license => set({ license })} />
          <Field label="Credit line" value={draft.attribution} maxLength={512} editable={!disabled}
            onChangeText={attribution => set({ attribution })} />
          <Choices label="Commercial use" options={permissions} value={draft.commercialUse} disabled={disabled}
            onChange={commercialUse => set({ commercialUse })} />
          <Choices label="Redistribution" options={permissions} value={draft.redistribution} disabled={disabled}
            onChange={redistribution => set({ redistribution })} />
          <Choices label="Modification" options={permissions} value={draft.modification} disabled={disabled}
            onChange={modification => set({ modification })} />
          <Toggle label="I may use this arrangement for personal practice" value={draft.personalUseAttested}
            disabled={disabled || draft.rights === 'unknown'} onChange={personalUseAttested => set({ personalUseAttested })}
            hint={draft.rights === 'unknown' ? 'Choose your right to use it first.' : 'Recorded with today’s date. KeyFlow does not verify it.'} />
        </>
      )}
    </View>
  );
}
