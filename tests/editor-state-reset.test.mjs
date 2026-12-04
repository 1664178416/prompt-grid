import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/editor/Editor.tsx', import.meta.url), 'utf8');
const promptBranch = source.match(/if \(prompt\) \{([\s\S]*?)\n      \} else \{/i)?.[1];
assert.ok(promptBranch, 'Editor prompt synchronization branch should exist');

test('clears variable inputs and selected test case when the active prompt changes', () => {
  assert.match(promptBranch, /setFilledVars\(\{\}\)/);
  assert.match(promptBranch, /setActiveTestCaseId\(null\)/);
  assert.match(source, /const nextPromptId = prompt\?\.id \?\? null;[\s\S]*?setIsOptimizerOpen\(false\)/);
});

const editor = ts.createSourceFile('Editor.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let syncEffect;
function findSyncEffect(node) {
  if (ts.isCallExpression(node) && node.expression.getText(editor) === 'useEffect'
    && node.arguments[0]?.getText(editor).includes('const nextPromptId')) {
    syncEffect = node.arguments[0];
  }
  ts.forEachChild(node, findSyncEffect);
}
findSyncEffect(editor);
assert.ok(syncEffect, 'Editor must provide a prompt synchronization effect');
const effectSource = ts.transpileModule(`exports.sync = ${syncEffect.getText(editor)};`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function createSyncHarness() {
  const state = {};
  const timers = new Map();
  let nextTimer = 0;
  const context = {
    exports: {},
    prompt: undefined,
    syncedPromptId: { current: null },
    flushPendingPromptUpdate() {},
    extractPromptVariables: () => [],
    window: {
      setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer; },
      clearTimeout(id) { timers.delete(id); },
    },
  };
  for (const name of new Set(syncEffect.getText(editor).match(/\bset[A-Z]\w*/g))) {
    context[name] = (value) => { state[name] = value; };
  }
  runInNewContext(effectSource, context);
  return {
    state,
    sync(prompt) { context.prompt = prompt; return context.exports.sync(); },
    flush() {
      const pending = [...timers.values()];
      timers.clear();
      for (const callback of pending) callback();
    },
  };
}

test('loads the prompt when an effect is cleaned up and replayed before its timer runs', () => {
  const harness = createSyncHarness();
  const prompt = { id: 'a', title: 'Prompt A', content: 'Content A' };
  const cleanup = harness.sync(prompt);
  cleanup();
  harness.sync({ ...prompt });
  harness.flush();
  assert.equal(harness.state.setTitle, 'Prompt A');
  assert.equal(harness.state.setContent, 'Content A');
});

test('keeps local edits on same-prompt updates after completing synchronization', () => {
  const harness = createSyncHarness();
  const prompt = { id: 'a', title: 'Prompt A', content: 'Saved content' };
  const cleanup = harness.sync(prompt);
  harness.flush();
  harness.state.setContent = 'Unsaved local edit';
  cleanup();
  harness.sync({ ...prompt, title: 'Updated metadata' });
  harness.flush();
  assert.equal(harness.state.setContent, 'Unsaved local edit');
});

test('loads only the newest prompt when switching before synchronization completes', () => {
  const harness = createSyncHarness();
  const cleanup = harness.sync({ id: 'a', title: 'Prompt A', content: 'Content A' });
  cleanup();
  harness.sync({ id: 'b', title: 'Prompt B', content: 'Content B' });
  harness.flush();
  assert.equal(harness.state.setTitle, 'Prompt B');
  assert.equal(harness.state.setContent, 'Content B');
});
