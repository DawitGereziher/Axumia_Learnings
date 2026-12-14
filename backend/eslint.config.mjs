// @ts-check
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['eslint.config.mjs', 'dist/**', 'coverage/**'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
      sourceType: 'commonjs',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      // Type-safety debt from `any` flows: reported as warnings so CI stays green while
      // they are paid down module by module (gap analysis Q-07, roadmap phase 8).
      // New code should not add to these counts.
      '@typescript-eslint/no-unsafe-argument': 'warn',
      '@typescript-eslint/no-unsafe-assignment': 'warn',
      '@typescript-eslint/no-unsafe-member-access': 'warn',
      '@typescript-eslint/no-unsafe-call': 'warn',
      '@typescript-eslint/no-unsafe-return': 'warn',
      // Status columns are strings in the database and enums in code until phase 4
      // moves them to database enums.
      '@typescript-eslint/no-unsafe-enum-comparison': 'warn',
      // Prisma Decimal values print correctly in messages.
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        {
          allowNumber: true,
          allowBoolean: true,
          allowNullish: true,
          allow: [
            {
              from: 'package',
              package: '@prisma/client-runtime-utils',
              name: 'Decimal',
            },
            { from: 'lib', name: 'Error' },
          ],
        },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
          ignoreRestSiblings: true,
        },
      ],
      // Its autofix removes casts that the compiler still needs here (Prisma JSON and
      // Redis results), so it is off until those types are tightened in phase 8.
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      // Framework hooks (guards, processors) must be async even when a body has no await.
      '@typescript-eslint/require-await': 'off',
      'prettier/prettier': ['error', { endOfLine: 'auto' }],
    },
  },
);
