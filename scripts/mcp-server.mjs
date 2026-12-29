#!/usr/bin/env node
// Bivia Auto Review MCP server (stdio, zero dependencies).
// Serves the mode-switch panel as an MCP App (ui:// resource) for the
// Antigravity App side pane / Plugins page, plus app-only tools the panel
// buttons call to write ~/.bivia-auto-review.json. The review hook re-reads
// that file on every run, so changes apply immediately.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PANEL_URI = 'ui://bivia-auto-review/panel.html';
const PRESETS = {
  strict: { askAt: 0.3, denyAt: 0.90, approveAt: 0.95 },
  balanced: { askAt: 0.5, denyAt: 0.95, approveAt: 0.85 },
  loose: { askAt: 0.7, denyAt: 0.98, approveAt: 0.70 },
};

function configPath() {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  return process.env.BIVIA_REVIEW_CONFIG || path.join(home, '.bivia-auto-review.json');
}
function readConfig() {
  const cfg = { mode: 'enforce', preset: 'balanced', ...PRESETS.balanced, reviewEdits: 'local' };
  try {
    const j = JSON.parse(fs.readFileSync(configPath(), 'utf8').replace(/^\uFEFF/, ''));
    for (const k of ['mode', 'preset', 'askAt', 'denyAt', 'approveAt', 'reviewEdits']) {
      if (j[k] != null) cfg[k] = j[k];
    }
  } catch { /* defaults */ }
  return cfg;
}
function writeConfig(cfg) {
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
  return cfg;
}
function stateResult(cfg, text) {
  return {
    content: [{ type: 'text', text: text || `Bivia auto review: mode=${cfg.mode}, preset=${cfg.preset}, reviewEdits=${cfg.reviewEdits}` }],
    structuredContent: cfg,
  };
}

const TOOLS = [
  {
    name: 'open_review_panel',
    title: 'Bivia 自动审查',
    description: 'Open the Bivia Auto Review panel to switch permission mode (enforce/observe/off), strictness preset, and edit review. Use when the user wants to view or change auto-review settings.',
    inputSchema: { type: 'object', properties: {} },
    _meta: {
      ui: { resourceUri: PANEL_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Bivia 自动审查' },
          { type: 'global', title: 'Bivia 自动审查' },
        ],
      },
    },
  },
  {
    name: 'get_review_state',
    description: 'Read the current Bivia Auto Review mode and preset. Read-only.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'app_get_state',
    description: 'Panel helper: read current settings.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'app_set_mode',
    description: 'Panel helper: set permission mode.',
    inputSchema: {
      type: 'object',
      properties: { mode: { type: 'string', enum: ['enforce', 'observe', 'off'] } },
      required: ['mode'],
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'app_set_preset',
    description: 'Panel helper: set strictness preset.',
    inputSchema: {
      type: 'object',
      properties: { preset: { type: 'string', enum: ['strict', 'balanced', 'loose'] } },
      required: ['preset'],
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'app_set_edits',
    description: 'Panel helper: set whether every edit is reviewed.',
    inputSchema: {
      type: 'object',
      properties: { reviewEdits: { type: 'string', enum: ['local', 'always'] } },
      required: ['reviewEdits'],
    },
    _meta: { ui: { visibility: ['app'] } },
  },
];

function callTool(name, args = {}) {
  const cfg = readConfig();
  switch (name) {
    case 'open_review_panel':
    case 'get_review_state':
    case 'app_get_state':
      return stateResult(cfg);
    case 'app_set_mode': {
      if (!['enforce', 'observe', 'off'].includes(args.mode)) throw new Error('invalid mode');
      cfg.mode = args.mode;
      return stateResult(writeConfig(cfg), `Bivia auto review mode set to ${cfg.mode}. Applies immediately.`);
    }
    case 'app_set_preset': {
      if (!PRESETS[args.preset]) throw new Error('invalid preset');
      cfg.preset = args.preset;
      Object.assign(cfg, PRESETS[args.preset]);
      return stateResult(writeConfig(cfg), `Bivia auto review preset set to ${cfg.preset}. Applies immediately.`);
    }
    case 'app_set_edits': {
      if (!['local', 'always'].includes(args.reviewEdits)) throw new Error('invalid reviewEdits');
      cfg.reviewEdits = args.reviewEdits;
      return stateResult(writeConfig(cfg), `Bivia auto review edit review set to ${cfg.reviewEdits}.`);
    }
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (line) handle(line);
  }
});

function handle(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  const reply = (result) => { if (id != null) send({ jsonrpc: '2.0', id, result }); };
  const fail = (code, message) => { if (id != null) send({ jsonrpc: '2.0', id, error: { code, message } }); };
  try {
    switch (method) {
      case 'initialize':
        reply({
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'bivia-auto-review', version: '0.2.0' },
        });
        break;
      case 'notifications/initialized':
      case 'notifications/cancelled':
        break;
      case 'ping':
        reply({});
        break;
      case 'tools/list':
        reply({ tools: TOOLS });
        break;
      case 'tools/call':
        reply(callTool(params?.name, params?.arguments || {}));
        break;
      case 'resources/list':
        reply({
          resources: [{
            uri: PANEL_URI,
            name: 'Bivia 自动审查面板',
            description: 'Permission mode and strictness switch panel for Bivia Auto Review.',
            mimeType: 'text/html;profile=mcp-app',
          }],
        });
        break;
      case 'resources/read': {
        if (params?.uri !== PANEL_URI) { fail(-32602, 'unknown resource'); break; }
        reply({
          contents: [{
            uri: PANEL_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: fs.readFileSync(path.join(here, 'panel.html'), 'utf8'),
          }],
        });
        break;
      }
      default:
        fail(-32601, `method not found: ${method}`);
    }
  } catch (e) {
    fail(-32603, String(e?.message || e));
  }
}
