import fs from 'node:fs';
fs.cpSync('src/web', 'dist/web', { recursive: true });
