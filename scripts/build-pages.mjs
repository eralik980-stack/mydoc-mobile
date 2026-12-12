// Сборка веб-демо для GitHub Pages: node scripts/build-pages.mjs [/подпуть]
// 1) expo export с baseUrl, 2) префикс подпути для иконок и манифеста, 3) PWA-манифест,
// 4) 404.html = index.html (глубокие ссылки), 5) .nojekyll (папка _expo).
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

const base = (process.argv[2] ?? process.env.EXPO_BASE_URL ?? '/mydoc-mobile').replace(/\/$/, '');
rmSync('dist', { recursive: true, force: true });
const r = spawnSync('npx expo export --platform web', { stdio: 'inherit', shell: true, env: { ...process.env, EXPO_BASE_URL: base } });
if (r.status !== 0) process.exit(r.status ?? 1);

let html = readFileSync('dist/index.html', 'utf8');
for (const f of ['apple-touch-icon.png', 'manifest.webmanifest']) html = html.replace(`href="/${f}"`, `href="${base}/${f}"`);
writeFileSync('dist/index.html', html);
writeFileSync(
  'dist/manifest.webmanifest',
  JSON.stringify(
    {
      name: 'MyDoc — пациент и врач',
      short_name: 'MyDoc',
      lang: 'ru',
      start_url: `${base}/`,
      scope: `${base}/`,
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#F4F6FA',
      theme_color: '#17294A',
      icons: [
        { src: `${base}/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: `${base}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    },
    null,
    2,
  ),
);
copyFileSync('dist/index.html', 'dist/404.html');
writeFileSync('dist/.nojekyll', '');
console.log(`\nГотово: dist/ для ${base}/ (index.html, 404.html, manifest.webmanifest, .nojekyll)`);
