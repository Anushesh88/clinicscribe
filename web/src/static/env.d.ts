/// <reference types="vite/client" />
// The extractor reads optional AI keys from process.env. vite.config.ts replaces it with {} in the
// browser-only build, so no key can ever be bundled.
declare const process: { env: Record<string, string | undefined> };
