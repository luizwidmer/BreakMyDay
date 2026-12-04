import { spawn } from 'node:child_process';

const DIALOG_SCRIPT = 'Add-Type -AssemblyName System.Windows.Forms;$m=[Console]::In.ReadToEnd();$f=New-Object System.Windows.Forms.Form;$f.TopMost=$true;$f.ShowInTaskbar=$false;$f.StartPosition="CenterScreen";$f.Width=1;$f.Height=1;$f.Opacity=0;$f.Show();try{$r=[System.Windows.Forms.MessageBox]::Show($f,$m,"BreakMyDay action approval",[System.Windows.Forms.MessageBoxButtons]::YesNo,[System.Windows.Forms.MessageBoxIcon]::Warning,[System.Windows.Forms.MessageBoxDefaultButton]::Button2);[Console]::Out.Write($r)}finally{$f.Close()}';
let confirmationActive = false;

/** Quote untrusted values so embedded newlines cannot impersonate review labels. */
export function reviewValue(value: unknown): string { return JSON.stringify(String(value ?? '')); }

/** Requires a visible, separate Windows Yes click. Missing desktop or timeout declines. */
export function confirmLocalAction(message: string): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false);
  if (message.length > 1500) return Promise.resolve(false);
  if (confirmationActive) return Promise.resolve(false);
  confirmationActive = true;
  const safeMessage = message.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ');
  return new Promise(resolve => {
    let finished = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = (value: boolean) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      confirmationActive = false;
      resolve(value);
    };
    let child;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-Command', DIALOG_SCRIPT], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch { finish(false); return; }
    let output = '';
    child.stdout.on('data', chunk => { output = (output + String(chunk)).slice(0, 32); });
    child.stderr.resume();
    child.on('error', () => finish(false));
    child.on('exit', code => finish(code === 0 && output.trim() === 'Yes'));
    child.stdin.on('error', () => finish(false));
    child.stdin.end(`A BreakMyDay client requested this action.\n\n${safeMessage}\n\nChoose No if you did not initiate it.`);
    timer = setTimeout(() => { child.kill(); finish(false); }, 60_000);
    timer.unref();
  });
}
