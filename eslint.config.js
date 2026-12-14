import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/coverage/**",
      "**/*.d.ts",
      // Die Entwuerfe aus Claude Design sind Vorlage, nicht Quelltext dieses Projekts.
      "AXON Studio Design-System/**",
      "apps/server/drizzle/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.worker } },
  },
  {
    files: ["apps/server/**/*.{ts,mjs}", "scripts/**/*.mjs", "*.config.{js,ts,mjs}"],
    languageOptions: { globals: globals.node },
  },
  {
    /*
     * `marke-aufbereiten.mjs` laeuft zwar unter Node, sein Kern steht aber in einem
     * `page.evaluate` und damit im Browser. Ohne diese Ausnahme meldet die Pruefung dort
     * `document is not defined`, obwohl genau das die Absicht ist.
     */
    files: ["scripts/marke-aufbereiten.mjs", "scripts/favicon.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Das Vorabskript laeuft im Browser, vor jedem Modul. Es ist bewusst kein TypeScript.
    files: ["apps/web/public/*.js"],
    languageOptions: { globals: globals.browser },
    rules: { "@typescript-eslint/no-unused-vars": "off" },
  },
  prettier,
);
