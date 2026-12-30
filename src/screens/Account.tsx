import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import type { ConfiguredCloud } from '@/data';
import { hostedProject, type CloudProject } from '@/data/cloudProject';
import { googleCallback } from '@/data/google';
import { AppText, Button } from '@/design';
import { studio, useStudio } from '@/runtime';
import { progressSync } from '@/runtime/progressSync';
import { Caption, confirm, ErrorNotice, Field, Section, ui, useAction } from './ui';

function ProjectSetup({ save, close, busy }: {
  save: (project: CloudProject) => void; close: () => void; busy: boolean;
}) {
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const { run, error } = useAction();
  function review() {
    void run(async () => {
      const project = hostedProject({ url, key });
      confirm('Trust this project?',
        `${project.url} will handle your sign-in. Only use a project you control or trust. Saving it does not sign you in or sync progress.`,
        'Trust and save', () => save(project));
    });
  }
  return (
    <View style={ui.stack}>
      <AppText variant="title">Set up sign-in</AppText>
      <Caption>No account service is configured. Use a trusted Supabase project with Google enabled. These settings stay on this device.</Caption>
      <Caption>In Supabase, allow this redirect: {googleCallback}</Caption>
      <Field label="Supabase project URL" value={url} onChangeText={setUrl} editable={!busy}
        keyboardType="url" autoCapitalize="none" autoCorrect={false} autoComplete="off"
        placeholder="https://<project-ref>.supabase.co" maxLength={256} />
      <Field label="Publishable key" value={key} onChangeText={setKey} editable={!busy}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no"
        placeholder="sb_publishable_…" maxLength={256} />
      <Caption>Use the public key only. Never enter a Google secret, service role key or password here.</Caption>
      <ErrorNotice error={error} />
      <View style={ui.wrap}>
        <Button label="Review project" onPress={review} disabled={busy} />
        <Button label="Keep practicing offline" variant="ghost" onPress={close} disabled={busy} />
      </View>
    </View>
  );
}

export function ProfileAccount() {
  const ready = useStudio(s => s.ready);
  const [cloud, setCloud] = useState<ConfiguredCloud | null>();
  const [email, setEmail] = useState<string | null>();
  const [setup, setSetup] = useState(false);
  const [message, setMessage] = useState('');
  const { run, busy, error } = useAction();
  const refresh = useCallback(async () => {
    setCloud(undefined);
    setEmail(undefined);
    setMessage('');
    setSetup(false);
    const current = await studio.cloud();
    setCloud(current);
    setEmail(current ? await current.email() : null);
  }, []);
  useFocusEffect(useCallback(() => {
    if (ready) void run(refresh);
  }, [ready, refresh, run]));

  function signIn() {
    if (!cloud) {
      setSetup(true);
      return;
    }
    void run(async () => {
      progressSync.stop();
      setMessage('');
      if (await cloud.signInWithGoogle() === 'cancelled') {
        setMessage('Sign-in cancelled. You can try again or keep practicing offline.');
        return;
      }
      const address = await cloud.email();
      if (!address) throw new Error('Could not read the saved sign-in. Check the account and try again.');
      setEmail(address);
      setMessage('Signed in. No progress sent.');
    });
  }
  function signOut() {
    if (!cloud) return;
    void run(async () => {
      progressSync.stop();
      try { await cloud.signOut(); } finally { await refresh(); }
      setMessage('Signed out. Local progress and its account pairing remain.');
    });
  }
  function remove() {
    confirm('Remove this project?', 'Remove account settings from this device? Your local library, account pairing and cloud data stay intact.',
      'Remove project', () => run(async () => {
        await studio.removeCloud();
        await refresh();
      }), true);
  }
  return (
    <Section>
      {setup ? (
        <ProjectSetup busy={busy} close={() => setSetup(false)} save={project => run(async () => {
          await studio.configureCloud(project);
          await refresh();
          setMessage('Project saved. Sign in to connect your account.');
        })} />
      ) : (
        <View style={ui.wrap}>
          <View style={[ui.label, ui.cell]}>
            <AppText variant="label">{email ? `Saved sign-in · ${email}` : 'Optional account'}</AppText>
            <Caption>{email ? 'Progress sync is a separate choice in Settings.'
              : cloud ? 'Email sign-in and optional sync are in Settings.' : 'Practice offline without signing in.'}</Caption>
            {cloud && <Caption>{cloud.project}</Caption>}
          </View>
          {email === null && <Button label="Sign in with Google" variant="secondary" disabled={busy} onPress={signIn} />}
          {(email || (cloud && error && email === undefined)) && <Button label="Sign out" variant="ghost" disabled={busy} onPress={signOut} />}
          {cloud?.deviceSetup && email === null && <Button label="Remove project" variant="ghost" disabled={busy} onPress={remove} />}
          {error && email === undefined && <Button label="Retry account" variant="secondary" disabled={busy} onPress={() => run(refresh)} />}
        </View>
      )}
      {busy && <AppText accessibilityLiveRegion="polite">Checking your account…</AppText>}
      {!!message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
      <ErrorNotice error={error} />
    </Section>
  );
}
