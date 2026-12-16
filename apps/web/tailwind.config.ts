import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#07090f",
          900: "#0b0e17",
          850: "#10141f",
          800: "#151a28",
          700: "#222a3d",
          600: "#39435c",
        },
        mist: {
          100: "#eef2ff",
          200: "#cbd3e6",
          300: "#a2adc7",
          400: "#7a86a3",
        },
        signal: {
          DEFAULT: "#7c8cff",
          soft: "#aab4ff",
          dim: "#4b59c9",
        },
      },
      fontFamily: {
        sans: ["Inter", "Segoe UI", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "Cascadia Code", "Consolas", "ui-monospace", "monospace"],
      },
      boxShadow: {
        panel: "0 1px 0 0 rgba(255,255,255,0.04) inset, 0 18px 50px -28px rgba(0,0,0,0.8)",
      },
    },
  },
  plugins: [],
};

export default config;
