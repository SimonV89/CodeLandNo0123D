import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defineTour, jumpTour, previousTour, renderSay, resolveTour, skipTour, spokenText, stepDuration, tickTour, typedText } from './tour.mjs';

const world = {
  continent: { uid: 'project-1', kind: 'project', title: '基础平台' },
  places: [
    { uid: 'domain-1', kind: 'domain', title: '边缘入口', parentUid: 'project-1' },
    { uid: 'town-1', kind: 'capability', title: '网关', parentUid: 'domain-1' },
    { uid: 'building-1', kind: 'element', title: '网关的实现', parentUid: 'town-1' },
  ],
};
const names = [
  { uid: 'project-1', slug: 'base-platform', kind: 'project' },
  { uid: 'domain-1', slug: 'domains/fd-edge', kind: 'domain' },
  { uid: 'town-1', slug: 'capabilities/fd-gateway', kind: 'capability' },
  { uid: 'building-1', slug: 'elements/fd-gateway-core', kind: 'element' },
];

test('a script types, holds, and then advances one step', () => {
  const steps = [{ say: '你好' }, { say: '下一句' }];
  let state = { index: 0, elapsed: 0, playing: true, done: false, steps };
  state = tickTour(state, 0.05);
  assert.equal(typedText('你好', state.elapsed), '');
  state = tickTour(state, 2 / 16);
  assert.equal(typedText('你好', state.elapsed), '你好');
  state = tickTour(state, stepDuration('你好'));
  assert.equal(state.index, 1);
  assert.equal(state.elapsed, 0);
  assert.equal(state.playing, true);
});

test('pause freezes the typewriter and skip leaves the step', () => {
  const steps = [{ say: '第一句介绍' }, { say: '第二句介绍' }, { say: '最后一句' }];
  let state = { index: 0, elapsed: 0.4, playing: false, done: false, steps };
  assert.equal(tickTour(state, 3), state);
  state = skipTour({ ...state, playing: true });
  assert.equal(state.index, 1);
  assert.equal(state.elapsed, 0);
  state = skipTour(skipTour(state));
  assert.equal(state.done, true);
  assert.equal(state.playing, false);
  assert.equal(typedText(steps[2].say, state.elapsed), steps[2].say);
  state = previousTour(state);
  assert.equal(state.index, 1);
  assert.equal(state.playing, true);
  assert.equal(state.done, false);
});

test('markdown renders, and a casual line can replace the professional one', () => {
  assert.match(renderSay('**区** 是职责'), /<strong>区<\/strong>/);
  assert.match(renderSay('先看==整体=='), /<mark>整体<\/mark>/);
  assert.match(renderSay('- 镇\n- 建筑'), /<li>镇<\/li><li>建筑<\/li>/);
  assert.match(renderSay('# 大陆'), /<h3>大陆<\/h3>/);
  assert.equal(renderSay('<script>alert(1)</script>').includes('<script>'), false);
  assert.match(renderSay('🙂 先看前端'), /🙂 先看前端/);
  const step = { say: '专业说明。', casual: '🙂 **轻松**一点' };
  assert.equal(spokenText(step, 'professional'), '专业说明。');
  assert.equal(spokenText(step, 'casual'), '🙂 **轻松**一点');
  assert.equal(spokenText({ say: '只有专业。' }, 'casual'), '只有专业。');
  const state = jumpTour({ index: 0, elapsed: 4, playing: false, done: true, steps: [step, step, step], voice: 'casual' }, 2);
  assert.equal(state.index, 2);
  assert.equal(state.elapsed, 0);
  assert.equal(state.playing, true);
  assert.equal(state.voice, 'casual');
});

test('resolve accepts a slug and refuses a concept this version does not have', () => {
  const ok = resolveTour({
    title: '先看边缘',
    project: 'base-platform',
    steps: [
      { say: '整座大陆。', focus: { kind: 'project', ref: 'base-platform' }, gaze: 'down' },
      { say: '网关这一座。', focus: { kind: 'element', ref: 'elements/fd-gateway-core' }, gaze: 'near' },
    ],
  }, world, names);
  assert.equal(ok.ok, true);
  assert.equal(ok.tour.steps[1].focus.uid, 'building-1');
  assert.equal(ok.tour.steps[0].gaze, 'down');

  const missing = resolveTour({
    title: '先看边缘',
    steps: [{ say: '没有这座。', focus: { kind: 'element', ref: 'elements/missing' } }],
  }, world, names);
  assert.equal(missing.ok, false);
  assert.match(missing.errors.join('\n'), /elements\/missing/);

  const wrongKind = resolveTour({
    title: '先看边缘',
    steps: [{ say: '看错了层。', focus: { kind: 'domain', ref: 'elements/fd-gateway-core' } }],
  }, world, names);
  assert.match(wrongKind.errors.join('\n'), /它是 element/);
});

test('defineTour keeps the caller’s words and refuses an unknown slug', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'codeland-tour-'));
  const vault = path.join(dir, 'atlas');
  const tours = path.join(dir, 'tours');
  writeConcept(vault, 'base.md', {
    uid: 'p1', slug: 'base-platform', kind: 'project', title: '基础平台', domains: ['domains/fd-edge'],
  }, '给程序员看的架构。');
  writeConcept(vault, 'edge.md', {
    uid: 'd1', slug: 'domains/fd-edge', kind: 'domain', title: '边缘入口',
  }, '请求从这里进来。');
  writeConcept(vault, 'gateway.md', {
    uid: 'c1', slug: 'capabilities/fd-gateway', kind: 'capability', title: '网关', domain: 'domains/fd-edge',
    elements: ['elements/fd-gateway-core'],
  }, '验签并转发。');
  writeConcept(vault, 'core.md', {
    uid: 'e1', slug: 'elements/fd-gateway-core', kind: 'element', title: '网关的实现',
  }, '这一组源码构成网关。');
  try {
    const saved = defineTour({
      id: 'read-the-edge',
      title: '先看边缘',
      steps: [
        { say: '这是我写的介绍。', casual: '🙂 **边缘**先看这里', focus: { kind: 'domain', ref: 'domains/fd-edge' }, gaze: 'side' },
        { say: '再靠近网关。', focus: { kind: 'element', ref: 'elements/fd-gateway-core' }, gaze: 'near' },
      ],
    }, { vaultDir: vault, toursDir: tours });
    assert.equal(saved.ok, true);
    const file = JSON.parse(readFileSync(saved.file, 'utf8'));
    assert.equal(file.steps[0].say, '这是我写的介绍。');
    assert.equal(file.steps[0].casual, '🙂 **边缘**先看这里');
    assert.equal(file.steps[1].focus.uid, 'e1');
    assert.equal(file.projectUid, 'p1');

    const refused = defineTour({
      title: '飞到不存在的区',
      steps: [{ say: '没有。', focus: { kind: 'domain', ref: 'domains/missing' } }],
    }, { vaultDir: vault, toursDir: tours });
    assert.equal(refused.ok, false);
    assert.match(refused.errors.join('\n'), /domains\/missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeConcept(vault, name, frontmatter, body) {
  mkdirSync(vault, { recursive: true });
  const lines = ['---', ...Object.entries(frontmatter).map(([key, value]) => `${key}: ${Array.isArray(value) ? `[${value.join(', ')}]` : value}`), '---', '', body, ''];
  writeFileSync(path.join(vault, name), lines.join('\n'));
}
