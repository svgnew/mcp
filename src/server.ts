#!/usr/bin/env npx tsx
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSvgNewMcpServer } from './create-server.js';
import { localPreview } from './local-preview.js';
import { AgentConnection, serviceOrigin } from './connection.js';
import { homedir } from 'node:os';
import { join } from 'node:path';

const apiBase = serviceOrigin(process.env.SVG_NEW_API_URL || undefined);
// Only the production origin may read/write the user's default credentials.
const directory = apiBase === 'https://svg.new' ? join(homedir(), '.config', 'svg.new') : undefined;
const server = createSvgNewMcpServer(
  process.env.SVG_NEW_API_KEY || new AgentConnection(apiBase, directory),
  apiBase,
  { direct: true, preview: localPreview }
);
server.connect(new StdioServerTransport()).catch((error) => {
  console.error('MCP server error:', error);
  process.exit(1);
});
