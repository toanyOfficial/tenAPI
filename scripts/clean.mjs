import { rm } from 'node:fs/promises';
const target = process.argv[2];
if (!['dist', '.test-dist'].includes(target)) throw new Error('Unsupported build directory');
await rm(new URL('../' + target + '/', import.meta.url), { recursive: true, force: true });
