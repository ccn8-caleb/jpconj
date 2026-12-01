import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The PNG/ICO icons (in src/public/) are rendered from src/icon.svg and src/favicon.svg. A failed render
// produces a near-empty image (e.g. a browser's "missing image" placeholder), so check each
// file is a real PNG of the right size with enough detail to be the emblem.
const read = (name) => readFileSync(new URL(`../public/${name}`, import.meta.url));
// The SVG sources stay in src/ (Vite bundles favicon.svg), not src/public/.
const readSource = (name) => readFileSync(new URL(`../${name}`, import.meta.url));

function pngSize(buf) {
	assert.equal(buf.subarray(1, 4).toString("ascii"), "PNG", "not a PNG");
	return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

for (const [file, size, minBytes] of [
	["android-chrome-192x192.png", 192, 12000],
	["android-chrome-512x512.png", 512, 40000],
	["icon-maskable-512.png", 512, 40000],
	["apple-touch-icon.png", 180, 6000],
]) {
	test(`${file} is a rendered ${size}px emblem`, () => {
		const buf = read(file);
		assert.deepEqual(pngSize(buf), [size, size]);
		assert.ok(buf.length >= minBytes, `${buf.length} bytes looks like a blank render`);
	});
}

test("favicon.ico holds 16, 32 and 48 px renders", () => {
	const buf = read("favicon.ico");
	assert.equal(buf.readUInt16LE(2), 1, "not an icon file");
	const count = buf.readUInt16LE(4);
	const sizes = Array.from({ length: count }, (_, i) => buf[6 + i * 16]);
	assert.deepEqual(sizes, [16, 32, 48]);
	for (let i = 0; i < count; i++) {
		const length = buf.readUInt32LE(6 + i * 16 + 8);
		assert.ok(length > 500, `the ${sizes[i]}px image is only ${length} bytes`);
	}
});

test("the SVG sources are the Katachi emblem", () => {
	for (const file of ["icon.svg", "favicon.svg"]) {
		const svg = readSource(file).toString("utf8");
		assert.match(svg, /<title>Katachi<\/title>/);
		assert.match(svg, /viewBox="0 0 64 64"/);
	}
});
