// Draws the app icon set and the Play Store graphics (icon, feature graphic) from the Bahi look:
// red cloth, white stitches, a pasted paper label with ₹. Needs `playwright`.  node scripts/build-brand.cjs
const { chromium } = require('playwright');
const { readFileSync } = require('fs');
const { join } = require('path');
const root = join(__dirname, '..');
const font = (f) => `url(data:font/ttf;base64,${readFileSync(join(root, 'assets/fonts', f)).toString('base64')})`;
const RED = '#B3141D', GOLD = '#FFE9A8', MAROON = '#7D0B12';

// Everything is drawn on a 1024 grid. `scale` shrinks the artwork (Android crops adaptive icons to a circle).
const stitches = (rings, inset, gap, r) => Array.from({ length: rings }, (_, i) => { const p = inset + i * gap; return `<rect x="${p}" y="${p}" width="${1024 - 2 * p}" height="${1024 - 2 * p}" rx="${r - i * 20}" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="13" stroke-dasharray="54 34" stroke-linecap="round"/>`; }).join('');
const label = `<g><rect x="252" y="232" width="520" height="560" rx="10" fill="#5C070D" opacity=".55" transform="translate(0 20)"/><rect x="252" y="232" width="520" height="560" rx="10" fill="${GOLD}"/><rect x="276" y="256" width="472" height="512" rx="4" fill="none" stroke="${MAROON}" stroke-width="9"/><text x="512" y="706" font-family="Rozha" font-size="590" text-anchor="middle" fill="${MAROON}">₹</text></g>`;
const svg = (inner, { bg, scale = 1, w = 1024 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${w}" height="${w}">${bg ? `<rect width="1024" height="1024" fill="${bg}"/>` : ''}<g transform="translate(${512 * (1 - scale)} ${512 * (1 - scale)}) scale(${scale})">${inner}</g></svg>`;
const mono = `<path fill-rule="evenodd" fill="#fff" d="M262 232H762a10 10 0 0 1 10 10V782a10 10 0 0 1-10 10H262a10 10 0 0 1-10-10V242a10 10 0 0 1 10-10ZM290 270V754H734V270Z"/><text x="512" y="706" font-family="Rozha" font-size="590" text-anchor="middle" fill="#fff">₹</text>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const draw = async (file, w, h, html, transparent) => {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<style>@font-face{font-family:Rozha;src:${font('RozhaOne-Regular.ttf')}}@font-face{font-family:Mukta;src:${font('Mukta-SemiBold.ttf')};font-weight:600}*{margin:0;box-sizing:border-box}body{width:${w}px;height:${h}px;overflow:hidden;background:transparent}svg{display:block}</style>${html}`);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: join(root, file), omitBackground: !!transparent });
  };
  const icon = (w) => svg(stitches(2, 58, 58, 120) + label, { bg: RED, w });
  await draw('assets/icon.png', 1024, 1024, icon(1024));
  await draw('docs/play/icon-512.png', 512, 512, icon(512));
  await draw('assets/favicon.png', 48, 48, svg(`<rect width="1024" height="1024" rx="190" fill="${RED}"/>` + label.replace('font-size="590"', 'font-size="660"').replace('y="706"', 'y="730"'), { w: 48 }), true);
  await draw('assets/splash-icon.png', 1024, 1024, svg(label, { scale: 0.8 }), true);
  await draw('assets/android-icon-background.png', 1024, 1024, svg(`<circle cx="512" cy="512" r="306" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="10" stroke-dasharray="38 26" stroke-linecap="round"/>`, { bg: RED }));
  await draw('assets/android-icon-foreground.png', 1024, 1024, svg(label, { scale: 0.62 }), true);
  await draw('assets/android-icon-monochrome.png', 1024, 1024, svg(mono, { scale: 0.72 }), true);
  const row = (n, a, c) => `<div style="display:flex;justify-content:space-between;height:47px;align-items:end;border-bottom:2px solid #C9D8EB;padding-bottom:3px"><span>${n}</span><span style="color:${c}">${a}</span></div>`;
  const col = (t, rows, sum, c) => `<div style="flex:1"><div style="font:400 31px Rozha;color:${RED};height:52px;border-bottom:2px solid #C9D8EB">${t}</div>${rows}<div style="border-top:3px solid #182A5C;border-bottom:7px double #182A5C;text-align:right;margin-top:8px;color:${c}">${sum}</div></div>`;
  await draw('docs/play/feature-graphic.png', 1024, 500, `<div style="width:1024px;height:500px;background:${RED};position:relative;font:600 25px Mukta;color:#182A5C">
    <svg width="1024" height="500" style="position:absolute">${[0, 1, 2].map((i) => `<rect x="${18 + i * 15}" y="${18 + i * 15}" width="${988 - i * 30}" height="${464 - i * 30}" rx="${22 - i * 5}" fill="none" stroke="#fff" stroke-opacity=".88" stroke-width="3" stroke-dasharray="14 9" stroke-linecap="round"/>`).join('')}</svg>
    <div style="position:absolute;left:84px;top:118px;width:440px;color:#fff"><div style="font:400 100px/1 Rozha">Hisaab</div><div style="font:600 35px/1.3 Mukta;margin-top:24px">Split bills with friends.<br>Know who owes whom.</div></div>
    <div style="position:absolute;right:78px;top:88px;width:400px;height:324px;background:#FFFDF6;padding:20px 24px;display:flex;gap:26px;box-shadow:0 12px 0 #7A0E15">${col('To get', row('Dev', '1,050', '#1D479E') + row('Asha', '900', '#1D479E') + row('Sana', '640', '#1D479E'), '2,590', '#1D479E')}<i style="width:7px;border:solid #DD8F8F;border-width:0 2px"></i>${col('To give', row('Nikhil', '2,300', RED) + row('&nbsp;', '', RED) + row('&nbsp;', '', RED), '2,300', RED)}</div></div>`);
  await b.close();
})();
