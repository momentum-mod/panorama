// USAGE: npm run get-mdi -- <icon-name | pictogrammers URL>...

import * as fs from 'node:fs';
import path from 'node:path';

// Source repo for https://pictogrammers.com/library/mdi, whose site doesn't serve raw SVGs
const BASE_URL = 'https://raw.githubusercontent.com/Templarian/MaterialDesign/master/svg/';
const IMAGES_DIR = path.join(import.meta.dirname, '../images');

const args = process.argv.slice(2);
if (args.length === 0) {
	console.error('Usage: npm run get-mdi -- <icon-name | pictogrammers URL>...');
	process.exit(1);
}

for (const arg of args) {
	try {
		const name = arg.match(/^(?:https:\/\/pictogrammers\.com\/library\/mdi\/icon\/)?([\da-z-]+)\/?$/)?.[1];
		if (!name) throw new Error('not a valid icon name or URL');

		const res = await fetch(`${BASE_URL}${name}.svg`);
		if (!res.ok) throw new Error(res.status === 404 ? 'icon not found' : `HTTP ${res.status}`);

		const d = (await res.text()).match(/<path d="([^"]+)"/)?.[1];
		if (!d) throw new Error('no <path> found in SVG');

		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n\t<path fill="#fff" d="${d}" />\n</svg>`;

		// wx: fail rather than overwrite, since many images aren't from MDI
		fs.writeFileSync(path.join(IMAGES_DIR, `${name}.svg`), svg, { flag: 'wx' });
		console.log(`Wrote images/${name}.svg`);
	} catch (error) {
		console.error(`${arg}: ${error.code === 'EEXIST' ? 'file already exists in images/' : error.message}`);
		process.exitCode = 1;
	}
}
