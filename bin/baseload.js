#!/usr/bin/env node
import { run } from '../src/cli.js';

const argv = process.argv.slice(2);

if (argv[0] === 'mcp' && !argv.includes('--help') && !argv.includes('-h')) {
  // MCP server on stdio. Nothing but protocol messages may go to stdout.
  const { serve } = await import('../src/mcp.js');
  await serve();
} else {
  try {
    process.exitCode = run(argv);
  } catch (e) {
    process.stderr.write(`baseload: ${e && e.message ? e.message : e}\n`);
    process.exitCode = 1;
  }
}
