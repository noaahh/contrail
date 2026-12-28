import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// On the phone a worklet takes along what it uses at the moment it is defined, so using a function or
// const from further down the same file throws as soon as the file loads. Bun does not see that.
const babel = require('@babel/core'), root = join(import.meta.dir, '..');
const { WORKLETS } = require('../babel.config.js');
const mine = [...new Bun.Glob('src/**/*.{ts,tsx}').scanSync(root)].filter((f) => !f.includes('.test.') && readFileSync(join(root, f), 'utf8').includes("'worklet'"));

export function early(file: string, whole: boolean): string[] {
  const ast = babel.parseSync(readFileSync(file, 'utf8'), { filename: file, babelrc: false, configFile: false, presets: [[require.resolve('babel-preset-expo'), {}]] }), out: string[] = [];
  babel.traverse(ast, {
    Function(path: any) {
      const body = path.node.body;
      if (!whole && !(body.directives ?? []).some((d: any) => d.value.value === 'worklet')) return;
      if (whole && path.getFunctionParent()) return;
      const top = path.findParent((p: any) => p.parentPath?.isProgram()) ?? path;
      path.traverse({
        ReferencedIdentifier(id: any) {
          const b = id.scope.getBinding(id.node.name);
          if (!b || b.scope !== path.scope.getProgramParent() || b.kind === 'module') return;
          const def = b.path.findParent((p: any) => p.parentPath?.isProgram()) ?? b.path;
          if (def.node.start > top.node.start) out.push(`${id.node.name} (line ${id.node.loc.start.line})`);
        },
      });
    },
  });
  return [...new Set(out)];
}
test('worklets use only what is defined above them', () => {
  const bad = Object.fromEntries([
    ...mine.map((f) => [f, early(join(root, f), false)] as const),
    ...[...WORKLETS].map((f: any) => [`core/${f}`, early(join(root, '../core', f), true)] as const),
  ].filter(([, v]) => v.length));
  expect(bad).toEqual({});
});
