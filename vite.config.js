// Vite builds src/ into dist/ for GitHub Pages and the Dockerfile.
// Files in src/public/ (the web manifest, the icons it lists, favicon.ico and the
// social preview image) are copied as they are, because the manifest refers to them
// by name. Everything else is bundled and gets hashed file names.
import { defineConfig } from "vite";

export default defineConfig({
	root: "src",
	envDir: "..", // .env at the repository root (the voice pack URL)
	base: "./", // relative URLs, so the build works under any path
	build: {
		outDir: "../dist",
		emptyOutDir: true,
	},
	server: { port: 1234 },
});
