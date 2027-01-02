import js from '@eslint/js';
import importXPlugin from 'eslint-plugin-import-x';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { createDb, createRepositories } from './backend/src/repositories/index.js';

// Build the canonical method table directly from the REAL createRepositories() factory (Task C.a).
const realReposForLint = createRepositories(
  createDb({
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'lint_wiring_inspection_placeholder_key_012345',
  }),
  {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'lint_wiring_inspection_placeholder_key_012345',
  },
);

const REAL_TOP_METHODS = new Set(
  Object.keys(realReposForLint).filter((k) => typeof realReposForLint[k] === 'function'),
);

const REAL_SUB_REPOS = new Map(
  Object.keys(realReposForLint)
    .filter(
      (k) =>
        realReposForLint[k] &&
        typeof realReposForLint[k] === 'object' &&
        !Array.isArray(realReposForLint[k]),
    )
    .map((repoName) => [
      repoName,
      new Set(
        Object.keys(realReposForLint[repoName]).filter(
          (fn) => typeof realReposForLint[repoName][fn] === 'function',
        ),
      ),
    ]),
);

export const goonjWiringPlugin = {
  rules: {
    'no-unknown-repository-method': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Disallow calling methods on repositories or sub-repositories that do not exist on real createRepositories()',
        },
        messages: {
          unknownTopMethod:
            'Repository method "repositories.{{method}}()" does not exist on real createRepositories().',
          unknownSubRepo:
            'Repository namespace "repositories.{{repo}}" does not exist on real createRepositories().',
          unknownSubMethod:
            'Repository method "{{repo}}.{{method}}()" does not exist on real createRepositories().',
        },
        schema: [],
      },
      create(context) {
        const repoRootIdentifiers = new Set(['repositories', 'repos']);
        const subRepoAliases = new Map();
        for (const repoName of REAL_SUB_REPOS.keys()) {
          subRepoAliases.set(repoName, repoName);
        }

        return {
          VariableDeclarator(node) {
            if (
              node.init &&
              node.init.type === 'Identifier' &&
              repoRootIdentifiers.has(node.init.name)
            ) {
              if (node.id.type === 'Identifier') {
                repoRootIdentifiers.add(node.id.name);
              } else if (node.id.type === 'ObjectPattern') {
                for (const prop of node.id.properties) {
                  if (
                    prop.type === 'Property' &&
                    prop.key.type === 'Identifier' &&
                    prop.value.type === 'Identifier' &&
                    REAL_SUB_REPOS.has(prop.key.name)
                  ) {
                    subRepoAliases.set(prop.value.name, prop.key.name);
                  }
                }
              }
            }
          },

          CallExpression(node) {
            const callee = node.callee;
            if (!callee || callee.type !== 'MemberExpression' || callee.computed) return;
            if (callee.property.type !== 'Identifier') return;

            const method = callee.property.name;
            const obj = callee.object;

            // Case 1: repositories.<method>() or destructured <subRepo>.<method>()
            if (obj.type === 'Identifier') {
              if (repoRootIdentifiers.has(obj.name)) {
                if (!REAL_TOP_METHODS.has(method)) {
                  context.report({
                    node: callee.property,
                    messageId: 'unknownTopMethod',
                    data: { method },
                  });
                }
                return;
              }

              const canonicalRepo = subRepoAliases.get(obj.name);
              if (canonicalRepo) {
                const methods = REAL_SUB_REPOS.get(canonicalRepo);
                if (!methods.has(method)) {
                  context.report({
                    node: callee.property,
                    messageId: 'unknownSubMethod',
                    data: { repo: canonicalRepo, method },
                  });
                }
              }
              return;
            }

            // Case 2: repositories.<subRepo>.<method>()
            if (
              obj.type === 'MemberExpression' &&
              !obj.computed &&
              obj.object.type === 'Identifier' &&
              repoRootIdentifiers.has(obj.object.name) &&
              obj.property.type === 'Identifier'
            ) {
              const repoName = obj.property.name;
              if (!REAL_SUB_REPOS.has(repoName)) {
                context.report({
                  node: obj.property,
                  messageId: 'unknownSubRepo',
                  data: { repo: repoName },
                });
                return;
              }
              if (!REAL_SUB_REPOS.get(repoName).has(method)) {
                context.report({
                  node: callee.property,
                  messageId: 'unknownSubMethod',
                  data: { repo: repoName, method },
                });
              }
            }
          },
        };
      },
    },
  },
};

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'frontend/public/qr-scanner-worker.min.js',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,jsx}'],
    plugins: {
      'import-x': importXPlugin,
    },
    rules: {
      'import-x/named': 'error',
      'import-x/default': 'error',
      'import-x/no-duplicates': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['backend/src/services/**/*.js'],
    plugins: {
      'goonj-wiring': goonjWiringPlugin,
    },
    rules: {
      'goonj-wiring/no-unknown-repository-method': 'error',
    },
  },
  {
    files: ['api/index.js', '**/scripts/**/*.{js,mjs}', 'backend/test/**/*.{js,mjs}', 'e2e/**/*.{js,mjs}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['frontend/src/**/*.{js,jsx}'],
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
    },
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.browser,
      },
    },
    settings: {
      react: { version: 'detect' },
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      ...reactPlugin.configs['jsx-runtime'].rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
];
