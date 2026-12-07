import type { Config } from "tailwindcss";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const lluviaPreset = require("@lluvia/design-tokens/tailwind-preset.js");

const config: Config = {
  presets: [lluviaPreset],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
  ],
};

export default config;
