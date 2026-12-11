import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", "dev-dist/**/*", ".gmp_cache/**/*", "node_modules/**/*", "legacy/**/*"],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
];
