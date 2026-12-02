import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// The tests cover the logic and the page's state, with the server stubbed.
// The state class uses runes, so the Svelte plugin compiles it. The browser
// condition picks Svelte's client build, where a rune holds a value.
export default defineConfig({
  plugins: [svelte()],
  resolve: { conditions: ['browser'] },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
