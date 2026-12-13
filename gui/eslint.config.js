import js from "@eslint/js";
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  { ignores: ["dist", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": hooks },
    rules: {
      ...hooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // The project's size limits (MOD-6): files, functions and nesting.
      "max-lines": ["error", { max: 600 }],
      "max-lines-per-function": ["error", { max: 60, skipComments: true }],
      "max-depth": ["error", 4],
    },
  },
  {
    // Dependencies point one way (MOD-3): the shared layers (lib, api, components) never import a screen's code.
    // `npm run cycles` (madge) holds the other half: no import cycle anywhere in src.
    files: ["src/lib/**/*.{ts,tsx}", "src/api/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["@/features/*", "**/features/*"], message: "lib, api and components never import features (MOD-3): move the shared part down into lib." }] }],
    },
  },
  {
    // A test file's describe() callback is the test module, not one function.
    files: ["src/**/*.test.{ts,tsx}"],
    rules: { "max-lines-per-function": "off" },
  },
);
