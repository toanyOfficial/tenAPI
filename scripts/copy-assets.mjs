import { cp, mkdir } from 'node:fs/promises';
await mkdir('dist/assets', { recursive: true });
await cp('assets/tax-invoice-template.xlsx', 'dist/assets/tax-invoice-template.xlsx');

await cp('assets/console', 'dist/assets/console', { recursive: true });
