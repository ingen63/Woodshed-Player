// #169: Svelte 5 with TypeScript in <script lang="ts"> (vitePreprocess), used by Vite and svelte-check.
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default { preprocess: vitePreprocess() };
