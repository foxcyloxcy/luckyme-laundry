import { copyFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir(new URL('./dist/', import.meta.url), { recursive: true });
await Promise.all([
  build({
    entryPoints: ['app.js'],
    bundle: true,
    minify: true,
    format: 'esm',
    target: ['es2022'],
    outfile: './dist/app.js',
  }),
  ...['index.html', 'styles.css', 'luckyme-washer.webp', '_headers'].map((name) =>
    copyFile(new URL(name, import.meta.url), new URL('./dist/' + name, import.meta.url))),
]);
