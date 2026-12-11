/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'schema-is-pure',
      comment: 'src/schema must not depend on other src layers or React',
      severity: 'error',
      from: { path: '^src/schema/' },
      to: { path: '^src/(runtime|editor|client|sync|io)/' },
    },
    {
      name: 'runtime-no-react-or-ui',
      comment: 'src/runtime must be pure TypeScript without React or UI/Sync/IO dependencies',
      severity: 'error',
      from: { path: '^src/runtime/' },
      to: { path: '^(src/(editor|client|sync|io)/|node_modules/react)' },
    },
    {
      name: 'sync-no-ui-or-runtime',
      comment: 'src/sync must only depend on schema',
      severity: 'error',
      from: { path: '^src/sync/' },
      to: { path: '^src/(runtime|editor|client|io)/' },
    },
    {
      name: 'io-no-ui-or-runtime',
      comment: 'src/io must only depend on schema',
      severity: 'error',
      from: { path: '^src/io/' },
      to: { path: '^src/(runtime|editor|client|sync)/' },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
};
