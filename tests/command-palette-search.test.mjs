import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/components/command-palette/CommandPalette.tsx', import.meta.url), 'utf8');

test('uses the trimmed normalized query when filtering command actions', () => {
  assert.match(source, /const normalizedSearch = deferredSearch\.trim\(\)\.toLowerCase\(\);/);
  assert.match(source, /label\.toLowerCase\(\)\.includes\(normalizedSearch\)/);
  assert.doesNotMatch(source, /label\.toLowerCase\(\)\.includes\(search\.toLowerCase\(\)\)/);
});
