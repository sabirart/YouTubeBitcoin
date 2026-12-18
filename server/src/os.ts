// Opens a finished file in the user's default player, or shows it selected in the file manager.
// Only ever called with paths the server created itself (never a path sent by a browser).
import { spawn } from 'node:child_process';
import path from 'node:path';

function launch(cmd: string, args: string[], verbatim = false): void {
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim });
    child.on('error', () => undefined); // a missing opener must never crash the server
    child.unref();
  } catch { /* ignore */ }
}

/** Plays the file with the program Windows (or macOS / Linux) has set for that type. */
export function openFile(file: string): void {
  if (process.platform === 'win32') launch('explorer.exe', [file]); // explorer hands the file to its default program, no shell quoting issues
  else if (process.platform === 'darwin') launch('open', [file]);
  else launch('xdg-open', [file]);
}

/** Opens the folder and selects the file. */
export function revealFile(file: string): void {
  if (process.platform === 'win32') launch('explorer.exe', [`/select,"${file}"`], true); // explorer needs this exact quoting
  else if (process.platform === 'darwin') launch('open', ['-R', file]);
  else launch('xdg-open', [path.dirname(file)]);
}
