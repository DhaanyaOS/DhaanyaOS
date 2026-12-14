import { spawnSync } from 'node:child_process';

const result = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' });

if (result.error?.code === 'ENOENT') {
  console.error(
    'cloudflared is required for the dev tunnel. On Windows, install it with:\n' +
      '  winget install --id Cloudflare.cloudflared --exact\n' +
      'Then restart your terminal or VS Code and run npm run dev:tunnel again.'
  );
  process.exit(1);
}

if (result.error) {
  console.error(`Unable to check cloudflared: ${result.error.message}`);
  process.exit(1);
}

if (result.status !== 0) {
  console.error('cloudflared was found but could not report its version.');
  process.exit(result.status || 1);
}
