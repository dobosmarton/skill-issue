import { defineConfig } from "oxlint";

export default defineConfig({
  // The components in ui/ are shadcn's own code, in shadcn's style.
  ignorePatterns: ["dist/**", "plugin/dist/**", "repos/**", "src/web/page/components/ui/**"],
  plugins: ["typescript", "unicorn", "oxc", "react"],
  categories: { correctness: "error" },
  rules: {
    // How code is written in this project.
    "func-style": ["error", "expression"],
    "max-lines-per-function": ["error", { max: 45, skipBlankLines: true, skipComments: true }],
    "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    "typescript/consistent-type-definitions": ["error", "type"],
    "typescript/explicit-function-return-type": "error",
    "typescript/explicit-module-boundary-types": "error",
    "typescript/no-explicit-any": "error",

    // The page shows text from skills that nobody has checked. It must never become HTML.
    "react/no-danger": "error",
    "react/jsx-no-script-url": "error",
    "react/rules-of-hooks": "error",
    "react/exhaustive-deps": "error",

    // Common mistakes that the "correctness" category leaves out.
    "no-array-constructor": "error",
    "no-case-declarations": "error",
    "no-empty": "error",
    "no-fallthrough": "error",
    "no-prototype-builtins": "error",
    "no-regex-spaces": "error",
    "no-var": "error",
    "prefer-const": "error",
    "prefer-rest-params": "error",
    "prefer-spread": "error",
    "preserve-caught-error": "error",
    "typescript/ban-ts-comment": "error",
    "typescript/no-empty-object-type": "error",
    "typescript/no-namespace": "error",
    "typescript/no-require-imports": "error",
    "typescript/no-unnecessary-type-constraint": "error",
    "typescript/no-unsafe-function-type": "error",
  },
});
