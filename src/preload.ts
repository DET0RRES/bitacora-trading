import { contextBridge, ipcRenderer } from 'electron';
import { dialogCommands, storeCommands, type JournalApi } from './bridge.ts';

const api = Object.fromEntries(
  [...storeCommands, ...dialogCommands].map(command => [
    command, (...args: unknown[]) => ipcRenderer.invoke('journal:' + command, ...args),
  ]),
) as JournalApi;
contextBridge.exposeInMainWorld('journal', api);
