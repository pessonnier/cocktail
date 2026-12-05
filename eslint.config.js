import js from "@eslint/js";

const readonly = (names) => Object.fromEntries(names.map((name) => [name, "readonly"]));
export default [
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      "firmware/**",
      ".platformio/**",
      ".venv/**",
      "web/hardware.js",
    ],
  },
  {
    ...js.configs.recommended,
    files: ["web/**/*.js", "tests/**/*.test.js", "tools/*.{cjs,mjs}", "eslint.config.js"],
    languageOptions: {
      ecmaVersion: "latest",
      globals: readonly([
        "console",
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "fetch",
        "AbortSignal",
        "URL",
      ]),
    },
    rules: {
      ...js.configs.recommended.rules,
      curly: ["error", "all"],
      eqeqeq: ["error", "always"],
      "no-var": "error",
      "prefer-const": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["web/**/*.js"],
    languageOptions: {
      globals: readonly([
        "document",
        "window",
        "location",
        "localStorage",
        "Notification",
        "navigator",
        "history",
      ]),
    },
  },
  {
    files: ["tests/**/*.test.js", "tools/*.{cjs,mjs}"],
    languageOptions: { globals: readonly(["process", "Buffer", "setImmediate"]) },
  },
  {
    files: ["tools/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: readonly(["require", "__dirname", "module"]),
    },
  },
];
