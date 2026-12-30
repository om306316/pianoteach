import { z } from 'zod';

export interface AuthStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const storageKey = 'keyflow.cloud.project';
const hosted = z.strictObject({
  url: z.string().trim().toLowerCase().regex(/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/).transform(value => value.replace(/\/$/, '')),
  key: z.string().trim().regex(/^sb_publishable_[A-Za-z0-9_-]{20,128}$/),
});
export type CloudProject = z.infer<typeof hosted>;

export function hostedProject(values: unknown): CloudProject {
  const result = hosted.safeParse(values);
  if (!result.success) {
    throw new Error('Use your hosted HTTPS project URL (https://<project-ref>.supabase.co) and sb_publishable_ key only.');
  }
  return result.data;
}

export async function loadProject(storage: AuthStorage, setup?: CloudProject) {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (url && key) {
    if (setup) throw new Error('This build already has a cloud project.');
    return { url, key, deviceSetup: false };
  }
  let saved: string | null;
  try {
    saved = await storage.getItem(storageKey);
  } catch {
    throw new Error('Could not read account settings. Unlock the device and retry.');
  }
  if (saved !== null) {
    if (setup) throw new Error('Remove the saved project before connecting another.');
    try {
      return { ...hostedProject(JSON.parse(saved)), deviceSetup: true };
    } catch {
      throw new Error('The saved cloud project is invalid. No connection was made.');
    }
  }
  if (!setup) return null;
  const project = hostedProject(setup);
  try {
    await storage.setItem(storageKey, JSON.stringify(project));
  } catch {
    throw new Error('Could not save account settings. Unlock the device and retry.');
  }
  return { ...project, deviceSetup: true };
}

export async function removeProject(storage: AuthStorage) {
  try {
    await storage.removeItem(storageKey);
  } catch {
    throw new Error('Could not remove account settings. Unlock the device and retry.');
  }
}
