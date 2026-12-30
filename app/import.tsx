import { Redirect, useLocalSearchParams } from 'expo-router';
import { ImportCenter } from '@/import/ImportCenter';

export default function Import() {
  const params = useLocalSearchParams<{ for?: string | string[]; online?: string }>();
  if (params?.online === 'midi') return <Redirect href="/discover" />;
  return <ImportCenter forSong={typeof params?.for === 'string' ? params.for : undefined} />;
}
