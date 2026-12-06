/** Read the YAML frontmatter Atlas stores at the top of a concept file. */
export function parseFrontmatter(text) {
  const match = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const lines = match[1].split(/\r?\n/);
  const data = {};
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim() || line.trimStart().startsWith('#')) {
      index += 1;
      continue;
    }
    const field = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!field) {
      index += 1;
      continue;
    }
    const key = field[1];
    const rest = field[2];
    if (rest === '') {
      const items = [];
      let next = index + 1;
      while (next < lines.length && /^\s+-\s+/.test(lines[next])) {
        items.push(unquote(lines[next].replace(/^\s+-\s+/, '').trim()));
        next += 1;
      }
      data[key] = items;
      index = items.length ? next : index + 1;
      continue;
    }
    data[key] = rest.startsWith('[') ? parseInlineList(rest) : unquote(rest.trim());
    index += 1;
  }
  return data;
}

/** First prose paragraph under the frontmatter, skipping headings and lists. */
export function firstParagraph(text) {
  const body = String(text).replace(/^---[\s\S]*?\n---\r?\n?/, '');
  const parts = [];
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (parts.length) break;
      continue;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith('- ') || trimmed.startsWith('|')) {
      if (parts.length) break;
      continue;
    }
    parts.push(trimmed);
  }
  return parts.join(' ').slice(0, 240);
}

function unquote(value) {
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return value;
}

function parseInlineList(value) {
  const end = value.lastIndexOf(']');
  const inner = value.slice(1, end === -1 ? undefined : end);
  const items = [];
  let current = '';
  let quote = '';
  for (const char of inner) {
    if (quote) {
      current += char;
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === ',') {
      const item = unquote(current.trim());
      if (item) items.push(item);
      current = '';
      continue;
    }
    current += char;
  }
  const tail = unquote(current.trim());
  if (tail) items.push(tail);
  return items;
}
