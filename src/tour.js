export const TOUR_CHARS_PER_SECOND = 16;
export const TOUR_HOLD_SECONDS = 1.8;
const GAZES = new Set(['near', 'down', 'side', 'out']);
const KINDS = new Set(['project', 'domain', 'capability', 'element']);

/** Professional `say`, or the casual line when that voice was written. */
export function spokenText(step, voice = 'professional') {
  if (voice === 'casual') {
    const casual = typeof step?.casual === 'string' ? step.casual.trim() : '';
    if (casual) return casual;
  }
  return typeof step?.say === 'string' ? step.say : '';
}

/** How long one spoken step stays on screen: typing, then a short hold. */
export function stepDuration(say) {
  return codePoints(say).length / TOUR_CHARS_PER_SECOND + TOUR_HOLD_SECONDS;
}

/** The prefix already typed at this moment in the step. */
export function typedText(say, elapsed) {
  const chars = codePoints(say);
  const count = elapsed <= 0 ? 0 : Math.min(chars.length, Math.floor(elapsed * TOUR_CHARS_PER_SECOND));
  return chars.slice(0, count).join('');
}

/**
 * Advance a playing tour by dt seconds.
 * state: { index, elapsed, playing, done, steps }
 */
export function tickTour(state, dt) {
  if (!state?.playing || state.done) return state;
  const say = spokenText(state.steps[state.index], state.voice);
  const elapsed = state.elapsed + Math.max(0, dt);
  if (elapsed + 1e-9 < stepDuration(say)) return { ...state, elapsed };
  if (state.index >= state.steps.length - 1) return { ...state, elapsed, playing: false, done: true };
  return { ...state, index: state.index + 1, elapsed: 0, playing: true, done: false };
}

/** Leave the current step. The last step finishes with its full text. */
export function skipTour(state) {
  if (state.index >= state.steps.length - 1) {
    return { ...state, elapsed: stepDuration(spokenText(state.steps[state.index], state.voice)), playing: false, done: true };
  }
  return { ...state, index: state.index + 1, elapsed: 0, playing: true, done: false };
}

/** Go back one step and play it from the first character. */
export function previousTour(state) {
  return { ...state, index: Math.max(0, state.index - 1), elapsed: 0, playing: true, done: false };
}

/** Jump to a step in the outline and play it from the first character. */
export function jumpTour(state, index) {
  const next = Math.max(0, Math.min((state.steps?.length || 1) - 1, index | 0));
  return { ...state, index: next, elapsed: 0, playing: true, done: false };
}

/**
 * Render a markdown prefix as HTML. Tags in the source stay text.
 * Headings, lists, bold, italic, code and http links are enough for a spoken step.
 */
export function renderSay(source) {
  const lines = balance(String(source ?? '')).split('\n');
  let html = '';
  let list = false;
  const closeList = () => { if (list) { html += '</ul>'; list = false; } };
  for (const line of lines) {
    const item = /^(?:[-*])\s+(.*)$/.exec(line);
    if (item) {
      if (!list) { html += '<ul>'; list = true; }
      html += `<li>${inline(item[1])}</li>`;
      continue;
    }
    closeList();
    if (!line.trim()) continue;
    const head = /^(#{1,3})\s+(.*)$/.exec(line);
    if (head) {
      const level = head[1].length + 2;
      html += `<h${level}>${inline(head[2])}</h${level}>`;
      continue;
    }
    html += `<p>${inline(line)}</p>`;
  }
  closeList();
  return html || '<p></p>';
}

/**
 * Check a script against one published world.
 * `names` supplies slug → uid for concepts this world actually contains.
 */
export function resolveTour(script, world, names = []) {
  const errors = [];
  if (!script || typeof script !== 'object' || Array.isArray(script)) {
    return { ok: false, errors: ['导览脚本不是对象'] };
  }
  const title = typeof script.title === 'string' ? script.title.trim() : '';
  if (!title) errors.push('导览缺少 title');
  const incoming = Array.isArray(script.steps) ? script.steps : null;
  if (!incoming?.length) errors.push('导览至少需要一步');

  const continent = world?.continent ?? null;
  const places = Array.isArray(world?.places) ? world.places : [];
  const byUid = new Map();
  if (continent?.uid) {
    byUid.set(continent.uid, {
      uid: continent.uid,
      slug: typeof continent.slug === 'string' ? continent.slug : '',
      kind: 'project',
      title: continent.title || '',
    });
  }
  for (const place of places) {
    if (!place?.uid || !place.kind) continue;
    byUid.set(place.uid, {
      uid: place.uid,
      slug: typeof place.slug === 'string' ? place.slug : '',
      kind: place.kind,
      title: place.title || '',
    });
  }
  const byKey = new Map();
  for (const record of byUid.values()) {
    byKey.set(record.uid, record);
    if (record.slug) byKey.set(record.slug, record);
  }
  for (const name of Array.isArray(names) ? names : []) {
    const record = name?.uid ? byUid.get(name.uid) : null;
    if (!record || typeof name.slug !== 'string' || !name.slug) continue;
    record.slug = name.slug;
    byKey.set(name.slug, record);
  }

  if (script.project) {
    const project = byKey.get(String(script.project).trim());
    if (!project || project.kind !== 'project' || project.uid !== continent?.uid) {
      errors.push(`导览不属于当前大陆：${script.project}`);
    }
  }

  const steps = [];
  for (const [index, step] of (incoming ?? []).entries()) {
    const where = `第 ${index + 1} 步`;
    const say = typeof step?.say === 'string' ? step.say.trim() : '';
    if (!say) errors.push(`${where}缺少 say`);
    const gaze = step?.gaze || 'down';
    if (!GAZES.has(gaze)) errors.push(`${where}的视角无效：${step?.gaze}`);
    const focus = step?.focus ?? {};
    const kind = focus.kind;
    if (!KINDS.has(kind)) {
      errors.push(`${where}的 focus.kind 无效`);
      continue;
    }
    const ref = String(focus.uid || focus.ref || (kind === 'project' ? continent?.uid || '' : '')).trim();
    if (!ref) {
      errors.push(`${where}缺少 focus.ref`);
      continue;
    }
    const found = byKey.get(ref);
    if (!found) {
      errors.push(`${where}引用了当前版本没有的概念：${ref}`);
      continue;
    }
    if (found.kind !== kind) {
      errors.push(`${where}把 ${ref} 当成了 ${kind}，它是 ${found.kind}`);
      continue;
    }
    const casual = typeof step?.casual === 'string' ? step.casual.trim() : '';
    steps.push({
      say,
      ...(casual ? { casual } : {}),
      gaze,
      focus: { kind: found.kind, uid: found.uid, ref: found.slug || ref, title: found.title },
    });
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    tour: {
      id: typeof script.id === 'string' ? script.id : '',
      title,
      projectUid: continent?.uid || script.projectUid || '',
      steps,
    },
  };
}

function codePoints(value) {
  return [...String(value ?? '')];
}

function balance(source) {
  let text = source;
  if ((text.match(/`/g) || []).length % 2) text += '`';
  if ((text.match(/==/g) || []).length % 2) text += '==';
  if ((text.match(/\*\*/g) || []).length % 2) text += '**';
  const singles = text.replace(/\*\*/g, '').match(/\*/g);
  if (singles && singles.length % 2) text += '*';
  return text;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function inline(raw) {
  let text = escapeHtml(raw);
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
  text = text.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  text = text.replace(/==([^=]+)==/g, '<mark>$1</mark>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  return text;
}
