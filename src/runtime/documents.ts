import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { z } from 'zod';
import { scoreBridge, type LocalFile } from '../../modules/keyflow-score';
import type { PdfPage } from '@/contracts';
import { diagnostic } from './errors';

const extensions = {
  midi: ['mid', 'midi'],
  musicxml: ['musicxml', 'xml', 'mxl'],
  pdf: ['pdf'],
  audio: ['wav'],
  backup: ['json'],
};
export type DocumentKind = keyof typeof extensions;
export interface PickedDocument extends LocalFile {
  name: string;
  bytes(): Promise<Uint8Array>;
  close(): Promise<void>;
  preview(page: number): Promise<PdfPage>;
  beginRecognition(): void;
  recognize(page: number, origin: string, token: string, remaining: number): Promise<Uint8Array>;
  cancel(): void;
}

const documentErrors: Record<string, string> = {
  ERR_DOCUMENT_SIZE: 'File or recognition result exceeds the size limit. Try fewer pages or a smaller file.',
  ERR_DOCUMENT_EMPTY: 'This file is empty.',
  ERR_PAGE_COUNT: 'Choose a PDF with 1 to 256 pages.',
  ERR_PAGE_SIZE: 'This page exceeds 8 MiB. Use a cleaner scan or an exported MusicXML file.',
  ERR_OMR_401: 'Check the access token on your recognition host.',
  ERR_OMR_413: 'The recognition host cannot process a page this large.',
  ERR_OMR_415: 'The host could not read this page.',
  ERR_OMR_422: 'No single readable score was found. Try a clearer page or use a desktop export.',
  ERR_OMR_429: 'The recognition host is busy. Wait and try again.',
  ERR_OMR_503: 'The recognition service is not available.',
  ERR_OMR_504: 'Recognition timed out. Try a simpler page or a desktop export.',
  ERR_CANCELLED: 'Recognition cancelled. No lesson was saved.',
  ERR_OMR_RESPONSE: 'The recognition host did not return a complete MusicXML file.',
};

function fileError(cause: unknown, fallback: string) {
  const failure = z.object({ code: z.string() }).safeParse(cause);
  diagnostic('Document processing', cause);
  return new Error(failure.success ? documentErrors[failure.data.code] ?? fallback : fallback);
}

export async function pickDocument(kind: DocumentKind): Promise<PickedDocument | null> {
  const bridge = scoreBridge;
  if (!bridge) throw new Error('Rebuild KeyFlow for Android to enable document imports.');
  const choice = await getDocumentAsync({
    type: kind === 'pdf' ? 'application/pdf' : '*/*',
    multiple: false,
    copyToCacheDirectory: false,
  });
  if (choice.canceled) return null;
  const asset = choice.assets[0];
  const name = asset.name.replace(/^.*[\\/]/, '').replace(/\p{Cc}/gu, '');
  if (!extensions[kind].some(ext => name.toLowerCase().endsWith(`.${ext}`))) {
    throw new Error(`Choose a ${extensions[kind].map(ext => `.${ext}`).join(' or ')} file.`);
  }
  const max = kind === 'pdf' ? 32 : kind === 'backup' ? 16 : 8;
  if ((asset.size ?? 0) > max * 1024 * 1024) throw new Error(`Choose a file under ${max} MiB.`);
  const file = await bridge.stage(asset.uri, kind).catch((cause: unknown) => {
    throw fileError(cause, kind === 'pdf'
      ? 'Could not open this PDF. Use a valid, unencrypted printed score.'
      : 'Could not read this file. Pick a local copy and try again.');
  });
  return {
    ...file,
    name,
    bytes: () => new File(file.uri).bytes(),
    close: () => bridge.close(file.id),
    cancel: () => bridge.cancel(file.id),
    beginRecognition: () => bridge.beginRecognition(file.id),
    preview: page => bridge.preview(file.id, page),
    async recognize(page, origin, token, remaining) {
      try {
        const uri = await bridge.recognize(file.id, page, origin, token, remaining);
        return await new File(uri).bytes();
      } catch (cause) {
        throw fileError(cause, 'Recognition failed. Check the host, trusted TLS certificate and service status.');
      }
    },
  };
}
