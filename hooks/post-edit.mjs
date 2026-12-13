#!/usr/bin/env node
// Claude Code PostToolUse hook for Edit and Write. Never blocks, never
// fails a session: any problem here ends in a silent exit 0.

import { hookMessage } from '../src/hook.js';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  try {
    const input = raw.trim() ? JSON.parse(raw) : {};
    const message = hookMessage(input);
    if (message) {
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: message } }),
      );
    }
  } catch {
    /* stay out of the way */
  }
  process.exitCode = 0;
});
