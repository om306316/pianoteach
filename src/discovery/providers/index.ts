import type { MidiSearchProvider } from '../types';
import { animezen } from './animezen';
import { archive } from './archive';
import { commons } from './commons';
import { freemidi } from './freemidi';
import { github } from './github';
import { lakh } from './lakh';
import { maestro } from './maestro';
import { midicollection } from './midicollection';
import { midisss } from './midisss';
import { mutopia } from './mutopia';
import { pianovera } from './pianovera';

export { animezen, archive, commons, freemidi, github, lakh, maestro, midicollection, midisss, mutopia, pianovera };

// Order is only the initial status order; ranking decides result order.
export const providers: readonly MidiSearchProvider[] = [
  midisss, pianovera, archive, midicollection, animezen, maestro, lakh, mutopia, commons, github, freemidi,
];

// Sites investigated without an allowed automated search or download. Shown only as a browser hand-off.
export const browserOnly = [
  { id: 'midishow', name: 'MidiShow', url: () => 'https://www.midishow.com/en',
    reason: 'Automated requests receive a Cloudflare challenge; downloads use site accounts and points.' },
  { id: 'synthz', name: 'Synthz', url: () => 'https://synthz.net/',
    reason: 'MIDI downloads are only served with a same-site Referer; KeyFlow does not forge one.' },
  { id: 'pianotify', name: 'Pianotify', url: () => 'https://pianotify.com/browse/midi-files',
    reason: 'Its terms prohibit scraping and bulk downloads; robots.txt disallows /search, /api and /download/.' },
] as const;
