import fs from 'node:fs';

const dest = process.argv[2] ?? 'dist/web';
fs.cpSync('src/web', dest, { recursive: true });
