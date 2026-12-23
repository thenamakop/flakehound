// A test command that never ends and has a child of its own. Both write their ids to a folder.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, role] = process.argv.slice(2);
// Ctrl+C alone must not be what ends them.
process.on('SIGINT', () => {});
if (role !== 'child') {
  spawn(process.execPath, [import.meta.filename, folder, 'child'], { stdio: 'ignore' });
}
writeFileSync(join(folder, `${role ?? 'command'}.pid`), String(process.pid));
setInterval(() => {}, 1000);
