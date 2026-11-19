import type { JournalStore } from './storage.ts';
import type { Attachment } from './model.ts';

export const storeCommands = [
  'profiles', 'createProfile', 'login', 'logout', 'sessionState', 'profileState', 'selectAccount', 'saveAccount',
  'saveSettings', 'journal', 'saveTrade', 'deleteTrade', 'moveTrade', 'saveDay',
  'saveWithdrawal', 'deleteWithdrawal', 'savePhaseCompletion', 'deletePhaseCompletion', 'stageMedia', 'readMedia', 'discardMedia',
] as const;

export const dialogCommands = ['chooseImages', 'readThumbnail', 'microphoneStatus', 'exportBackup', 'restoreBackup'] as const;
type StoreCommands = typeof storeCommands[number];
export type JournalApi = {
  [Command in StoreCommands]: (...args: Parameters<JournalStore[Command]>) => Promise<ReturnType<JournalStore[Command]>>;
} & {
  chooseImages: (account: string) => Promise<{ attachments: Attachment[]; errors: string[] }>;
  readThumbnail: (account: string, id: string) => Promise<{ data: Uint8Array; mime: string } | null>;
  microphoneStatus: () => Promise<'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown'>;
  exportBackup: () => Promise<boolean>;
  restoreBackup: () => Promise<ReturnType<JournalStore['profiles']> | null>;
};

declare global {
  interface Window { journal: JournalApi }
}
