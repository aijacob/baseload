// Minimal glob matching for `ignore` and custom agent patterns.
// Supports **, *, ?, {a,b} and [classes] on forward-slash paths.

/**
 * @param {string} glob
 * @returns {RegExp}
 */
export function globToRegExp(glob) {
  let g = glob.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  // "docs/" means everything under docs.
  if (g.endsWith('/')) g += '**';
  let re = '';
  let depth = 0;
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        const atStart = i === 0 || g[i - 1] === '/';
        if (g[i + 2] === '/' && atStart) {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      depth++;
      re += '(?:';
    } else if (c === '}' && depth > 0) {
      depth--;
      re += ')';
    } else if (c === ',' && depth > 0) re += '|';
    else if (c === '[') {
      const end = g.indexOf(']', i + 1);
      if (end === -1) re += '\\[';
      else {
        let cls = g.slice(i + 1, end);
        if (cls.startsWith('!')) cls = '^' + cls.slice(1);
        re += `[${cls.replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else re += c.replace(/[.+^$()|\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/**
 * Build one predicate from a list of globs. A pattern without a slash
 * matches the basename at any depth, like .gitignore.
 * @param {string[]} globs
 * @returns {(path: string) => boolean}
 */
export function matcher(globs) {
  const list = (globs || []).filter((g) => typeof g === 'string' && g.trim());
  if (!list.length) return () => false;
  const res = list.map((g) => {
    const clean = g.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const anyDepth = !clean.replace(/\/$/, '').includes('/');
    const re = globToRegExp(anyDepth && !clean.startsWith('**') ? `**/${clean}` : clean);
    // "docs" should also cover "docs/guide.md".
    const dir = globToRegExp(`${anyDepth && !clean.startsWith('**') ? '**/' : ''}${clean.replace(/\/$/, '')}/**`);
    return { re, dir };
  });
  return (p) => res.some(({ re, dir }) => re.test(p) || dir.test(p));
}
