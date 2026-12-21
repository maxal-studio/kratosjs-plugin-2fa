import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// Client tests (.tsx) pick jsdom with a `@vitest-environment jsdom` comment
		include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'test/**/*.test.ts'],
	},
});
