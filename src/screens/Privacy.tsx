import { useMutation } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { Cloud, FolderOutput, Trash2 } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { type CloudPort } from '@/contracts';
import { AppText, Button, useTheme } from '@/design';
import { studio, useStudio } from '@/runtime';
import { progressSync, useProgressSync } from '@/runtime/progressSync';
import { Caption, confirm, ErrorNotice, Field, Section, Toggle, ui, useAction } from './ui';

type Credentials = { email: string; password: string };

function SignIn({ busy, authenticate }: {
  busy: boolean; authenticate: (fields: Credentials, register: boolean) => Promise<void>;
}) {
  const { control, handleSubmit, resetField } = useForm<Credentials>({ defaultValues: { email: '', password: '' } });
  useFocusEffect(useCallback(() => () => { resetField('password'); }, [resetField]));
  const submit = (register: boolean) => handleSubmit(async fields => {
    try { await authenticate(fields, register); } finally { resetField('password'); }
  });
  return (
    <View style={ui.stack}>
      <Controller
        control={control} name="email"
        rules={{ validate: value => /^\S+@\S+\.\S+$/.test(value.trim()) || 'Enter your email address.' }}
        render={({ field, fieldState }) => (
          <View style={ui.group}>
            <Field
              label="Email" editable={!busy} value={field.value} onChangeText={field.onChange}
              keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
            />
            <ErrorNotice error={fieldState.error?.message ?? null} />
          </View>
        )}
      />
      <Controller
        control={control} name="password" rules={{ required: 'Enter a password.' }}
        render={({ field, fieldState }) => (
          <View style={ui.group}>
            <Field
              label="Password" editable={!busy} value={field.value} onChangeText={field.onChange}
              secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no"
            />
            <ErrorNotice error={fieldState.error?.message ?? null} />
          </View>
        )}
      />
      <Button label="Sign in" onPress={submit(false)} disabled={busy} />
      <Button label="Create account" variant="secondary" onPress={submit(true)} disabled={busy} />
    </View>
  );
}

function Sync({ cloud, disabled, setWorking }: {
  cloud: CloudPort; disabled: boolean; setWorking: (busy: boolean) => void;
}) {
  const { colors } = useTheme();
  const { run, busy, error } = useAction();
  const [email, setEmail] = useState<string | null>();
  const [message, setMessage] = useState('');
  const [lastSync, setLastSync] = useState<Date>();
  const status = useProgressSync(state => state.status);
  const automatic = status !== 'off' && status !== 'accountChanged';
  const remote = useMutation({
    retry: false, networkMode: 'always', gcTime: 0,
    mutationFn: async (operation: 'sync' | 'erase') => {
      const account = await cloud.email();
      if (!account || account !== email) {
        setEmail(account);
        setLastSync(undefined);
        throw new Error('Your sign-in changed. Check the account and try again.');
      }
      if (operation === 'erase') {
        await cloud.clear();
      } else {
        // Each downloaded page commits separately, including before a failed retry.
        try { await cloud.sync(); } finally { await studio.reload(); }
      }
    },
  });
  const blocked = busy || disabled || remote.isPending;
  function act(task: () => Promise<void>) {
    return run(async () => {
      setMessage('');
      setWorking(true);
      try { await task(); } finally { setWorking(false); }
    });
  }
  function authenticate(fields: Credentials, register: boolean) {
    return act(async () => {
      progressSync.stop();
      if (register) await cloud.signUp(fields.email.trim(), fields.password);
      else await cloud.signIn(fields.email.trim(), fields.password);
      const current = await cloud.email();
      setEmail(current);
      setMessage(current ? 'Signed in. No progress sent.' : 'Check your email for confirmation, then sign in.');
    });
  }
  function signOut() {
    void act(async () => {
      progressSync.stop();
      try { await cloud.signOut(); } finally {
        setLastSync(undefined);
        setEmail(await cloud.email());
      }
      setMessage('Signed out. Local progress and its account pairing remain.');
    });
  }
  function transfer(erase: boolean) {
    if (!email) return;
    confirm(
      erase ? 'Erase cloud progress?' : 'Sync progress?',
      erase ? `Remove remote progress for ${email}? Your account and local history remain. A later manual sync can upload that history again.`
        : `Merge KeyFlow lesson, Academy and arrangement summaries with ${email}? The first sync pairs this local library with this account. Changing accounts requires a local reset.`,
      erase ? 'Erase cloud progress' : 'Sync now',
      () => act(async () => {
        if (erase) progressSync.stop();
        await remote.mutateAsync(erase ? 'erase' : 'sync');
        if (erase) {
          setLastSync(undefined);
          setMessage('Remote progress erased. Local history is unchanged.');
        } else {
          setLastSync(new Date());
          setMessage('Progress synced.');
        }
      }), erase,
    );
  }
  function setAutomatic(value: boolean) {
    if (!value) {
      progressSync.stop();
      setMessage('Automatic sync off. Any transfer already in progress can finish.');
    } else if (email) {
      confirm('Sync while KeyFlow is open?',
        `Sync bundled lesson, Academy and arrangement summaries with ${email} now and after practice. Retry failed transfers while the app is in front. The first sync pairs this library with this account. Imports and practice copies stay local.`,
        'Enable sync', () => {
          setMessage('');
          setLastSync(undefined);
          progressSync.enable(cloud, email, studio.reload);
        });
    }
  }
  return (
    <View style={ui.stack}>
      <Caption>Sign-in does not start a transfer. Sync exchanges only bundled lesson, Academy and arrangement checkpoints and skill summaries. No imports, recordings, practice copies or note history.</Caption>
      {automatic && (
        <>
          <Toggle label="Sync while open" value onChange={setAutomatic} disabled={blocked}
            hint="Off at next launch. Pauses during practice and in the background." />
          <AppText accessibilityLiveRegion="polite" color={status === 'retry' ? colors.amber : colors.secondary}>
            {status === 'synced' ? 'Progress synced.' : status === 'syncing' ? 'Syncing progress…'
              : status === 'retry' ? 'Sync interrupted. Saved locally. Will retry; check your connection or sign-in.'
              : 'Progress queued. Sync resumes when KeyFlow is in front and practice stops.'}
          </AppText>
          <Button label="Sync now" variant="secondary" disabled={blocked || status === 'syncing'} onPress={progressSync.retry} />
        </>
      )}
      {status === 'accountChanged' && <Caption color={colors.amber}>Automatic sync stopped. Check your account before sharing progress again.</Caption>}
      {email === undefined ? (
        <Button label="Check cloud account" variant="secondary" onPress={() => act(async () => setEmail(await cloud.email()))} disabled={blocked} />
      ) : email ? (
        <>
          <AppText variant="label">Saved sign-in · {email}</AppText>
          {lastSync && <Caption>Last successful sync here: {lastSync.toLocaleString()}</Caption>}
          {!automatic && (
            <>
              <Button label="Sync progress" onPress={() => transfer(false)} disabled={blocked} />
              <Toggle label="Sync while open" value={false} onChange={setAutomatic} disabled={blocked}
                hint="Optional. Retry after disconnection until you close KeyFlow." />
            </>
          )}
          <Button label="Erase cloud progress" variant="secondary" onPress={() => transfer(true)} disabled={blocked} />
        </>
      ) : <SignIn busy={blocked} authenticate={authenticate} />}
      {(!!email || (email === undefined && !!error)) && <Button label="Sign out" variant="ghost" onPress={signOut} disabled={blocked} />}
      {busy && <AppText accessibilityLiveRegion="polite">Working on your account…</AppText>}
      {!!message && <AppText color={colors.primary} accessibilityLiveRegion="polite">{message}</AppText>}
      <ErrorNotice error={error} />
    </View>
  );
}

export function Privacy() {
  const { colors } = useTheme();
  const { run, busy, error } = useAction();
  const ready = useStudio(s => s.ready);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [cloud, setCloud] = useState<CloudPort | null>();
  const { run: check, error: projectError } = useAction();
  const loadCloud = useCallback(() => check(async () => {
    setCloud(undefined);
    setCloud(await studio.cloud());
  }), [check]);
  useFocusEffect(useCallback(() => {
    if (ready) void loadCloud();
    // Profile may have changed the project or signed in to another account.
    return () => setCloud(undefined);
  }, [ready, loadCloud]));
  const disabled = busy || working;
  function backup() {
    void run(async () => {
      setMessage('');
      await studio.backup();
      setMessage('Backup saved in the selected folder.');
    });
  }
  function restore() {
    confirm(
      'Replace local library?',
      'This replaces local songs, corrections, favorites, preferences and practice history. Private MIDI originals are removed, not restored. Keep the files you picked. Only choose your own backup.',
      'Choose backup', () => run(async () => {
        setMessage('');
        await studio.restore();
        if (!useStudio.getState().preferences.onboarded) router.replace('/');
        else setMessage('Local library restored. No sync was started.');
      }), true,
    );
  }
  function erase() {
    confirm(
      'Erase local data?',
      'This removes your saved sign-in, local songs and private MIDI copies, downloaded arrangements and MIDI files, favourites, progress, settings and account pairing. External backups, files you picked and cloud progress stay intact. This cannot be undone.',
      'Erase local data', () => run(async () => {
        setMessage('');
        await studio.clear();
        router.replace('/');
      }), true,
    );
  }
  return (
    <>
      <Section>
        <AppText variant="title">Privacy & backup</AppText>
        <Caption>Lessons work offline. Your library stays on this device. Score recognition, microphone tests and progress sync require separate choices.</Caption>
        <AppText variant="label" color={colors.amber}>Backups are not encrypted.</AppText>
        <Caption>Choose a private folder in the Android folder picker. The JSON backup (16 MiB limit) includes processed music, credits, corrections, settings, account pairing and progress, but no passwords, original MIDI files or microphone samples.</Caption>
        <View style={ui.wrap}>
          <Button label="Create backup" variant="secondary" icon={<FolderOutput size={19} color={colors.text} />}
            style={[ui.cell, { flexBasis: 168 }]} disabled={disabled} onPress={backup} />
          <Button label="Restore backup" variant="secondary" style={[ui.cell, { flexBasis: 168 }]} disabled={disabled} onPress={restore} />
        </View>
        <Button label="Erase local data" variant="ghost" icon={<Trash2 size={18} color={colors.coral} />} onPress={erase} disabled={disabled} />
        {busy && <AppText accessibilityLiveRegion="polite">Updating local data…</AppText>}
        {!!message && <AppText color={colors.primary} accessibilityLiveRegion="polite">{message}</AppText>}
        <ErrorNotice error={error} />
      </Section>
      <Section>
        <View style={ui.row}>
          <Cloud color={colors.secondary} size={21} />
          <AppText variant="title" style={ui.grow}>Optional progress sync</AppText>
        </View>
        {cloud && <Sync cloud={cloud} disabled={busy} setWorking={setWorking} />}
        {cloud === null && <Caption>Not configured. Open Profile → Progress → Sign in with Google to set up an account service, or keep practicing offline.</Caption>}
        {projectError && <Button label="Retry account" variant="secondary" onPress={loadCloud} />}
        <ErrorNotice error={projectError} />
      </Section>
    </>
  );
}
