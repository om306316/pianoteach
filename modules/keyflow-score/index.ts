import { requireOptionalNativeModule } from 'expo';
import type { PdfPage } from '../../src/contracts';

export interface LocalFile {
  id: string;
  uri: string;
  pages: number;
}

interface ScoreBridge {
  stage(uri: string, kind: string): Promise<LocalFile>;
  preview(id: string, page: number): Promise<PdfPage>;
  beginRecognition(id: string): void;
  recognize(id: string, page: number, origin: string, token: string, limit: number): Promise<string>;
  cancel(id: string): void;
  close(id: string): Promise<void>;
}

export const scoreBridge = requireOptionalNativeModule<ScoreBridge>('KeyflowScore');
