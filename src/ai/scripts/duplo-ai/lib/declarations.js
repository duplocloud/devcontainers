'use strict';

// Reads and validates declarations (ai.d/<feature>.json) and agent options
// (ai-agents/<agent>.json). Nothing here throws on bad input: problems are
// returned as `errors` strings prefixed with the file path.

const fs = require('node:fs');
const path = require('node:path');

const AGENTS = ['claude', 'codex', 'antigravity'];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value) {
  return typeof value === 'string' && value.length > 0;
}

// Names and sources end up as arguments to an agent CLI, where a leading
// "-" would be read as an option.
function startsWithDash(value) {
  return typeof value === 'string' && value.startsWith('-');
}

function isStringMap(value) {
  return isObject(value) && Object.values(value).every((v) => typeof v === 'string');
}

function checkPluginRef(ref, where) {
  if (!isObject(ref)) return `${where} must be an object`;
  if (!Array.isArray(ref.agents) || ref.agents.length === 0) return `${where}.agents must be a non-empty array`;
  for (const agent of ref.agents) {
    if (!AGENTS.includes(agent)) return `${where}.agents has unknown agent ${JSON.stringify(agent)} (expected ${AGENTS.join(', ')})`;
  }
  if (ref.includesMcp !== undefined && typeof ref.includesMcp !== 'boolean') return `${where}.includesMcp must be true or false`;
  const bySource = ref.source !== undefined;
  const byMarketplace = ref.plugin !== undefined || ref.marketplace !== undefined;
  if (bySource && byMarketplace) return `${where} needs either source, or plugin and marketplace, not both`;
  if (bySource) {
    if (!isString(ref.source)) return `${where}.source must be a non-empty string`;
    return startsWithDash(ref.source) ? `${where}.source must not start with "-"` : null;
  }
  if (!isString(ref.plugin) || !isString(ref.marketplace)) return `${where} needs plugin and marketplace strings, or a source`;
  if (startsWithDash(ref.plugin)) return `${where}.plugin must not start with "-"`;
  if (startsWithDash(ref.marketplace)) return `${where}.marketplace must not start with "-"`;
  return null;
}

function checkMcpServer(server, where) {
  if (!isObject(server)) return `${where} must be an object`;
  if (server.type === 'http') {
    if (!isString(server.url)) return `${where}.url must be a non-empty string`;
    if (server.headers !== undefined && !isStringMap(server.headers)) return `${where}.headers must map names to strings`;
    if (server.headersHelper !== undefined && !isString(server.headersHelper)) return `${where}.headersHelper must be a non-empty string`;
    return null;
  }
  if (server.type === 'stdio') {
    if (!isString(server.command)) return `${where}.command must be a non-empty string`;
    if (server.args !== undefined && !(Array.isArray(server.args) && server.args.every((a) => typeof a === 'string'))) {
      return `${where}.args must be an array of strings`;
    }
    if (server.env !== undefined && !isStringMap(server.env)) return `${where}.env must map names to strings`;
    return null;
  }
  return `${where}.type must be "http" or "stdio"`;
}

// Returns the first problem with a parsed declaration, or null when valid.
function checkDeclaration(decl) {
  if (!isObject(decl)) return 'declaration must be a JSON object';
  if (!isString(decl.feature)) return 'feature must be a non-empty string';
  if (decl.plugins !== undefined) {
    if (!Array.isArray(decl.plugins)) return 'plugins must be an array';
    for (let i = 0; i < decl.plugins.length; i++) {
      const problem = checkPluginRef(decl.plugins[i], `plugins[${i}]`);
      if (problem) return problem;
    }
  }
  if (decl.mcp !== undefined) {
    if (!isObject(decl.mcp)) return 'mcp must be an object of servers';
    for (const [name, server] of Object.entries(decl.mcp)) {
      if (startsWithDash(name)) return `mcp server name ${JSON.stringify(name)} must not start with "-"`;
      const problem = checkMcpServer(server, `mcp.${name}`);
      if (problem) return problem;
    }
  }
  return null;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// loadDeclarations(dir) -> { declarations, errors }
// Loads every *.json in `dir` in name order. A missing dir is not an error.
function loadDeclarations(dir) {
  const declarations = [];
  const errors = [];
  let names;
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return { declarations, errors };
    return { declarations, errors: [`${dir}: ${err.message}`] };
  }
  for (const name of names) {
    const file = path.join(dir, name);
    let decl;
    try {
      decl = readJson(file);
    } catch (err) {
      errors.push(`${file}: ${err.message}`);
      continue;
    }
    const problem = checkDeclaration(decl);
    if (problem) errors.push(`${file}: ${problem}`);
    else declarations.push(decl);
  }
  return { declarations, errors };
}

// loadAgentOptions(file) -> { options: { plugins, marketplaces }, errors }
// A missing file means no options. Invalid entries are dropped and reported.
function loadAgentOptions(file) {
  const options = { plugins: [], marketplaces: [] };
  const errors = [];
  let raw;
  try {
    raw = readJson(file);
  } catch (err) {
    if (err.code !== 'ENOENT') errors.push(`${file}: ${err.message}`);
    return { options, errors };
  }
  if (!isObject(raw)) return { options, errors: [`${file}: agent options must be a JSON object`] };
  for (const key of ['plugins', 'marketplaces']) {
    if (raw[key] === undefined) continue;
    if (!Array.isArray(raw[key])) {
      errors.push(`${file}: ${key} must be an array of strings`);
      continue;
    }
    for (const entry of raw[key]) {
      if (!isString(entry)) {
        errors.push(`${file}: ${key} entry ${JSON.stringify(entry)} must be a non-empty string`);
      } else if (key === 'plugins' && !/^[^@\s]+@\S+$/.test(entry)) {
        errors.push(`${file}: plugin ${JSON.stringify(entry)} must look like name@marketplace`);
      } else if (key === 'plugins' && /^-|@-/.test(entry)) {
        errors.push(`${file}: plugin ${JSON.stringify(entry)}: name and marketplace must not start with "-"`);
      } else if (startsWithDash(entry)) {
        errors.push(`${file}: marketplace ${JSON.stringify(entry)} must not start with "-"`);
      } else {
        options[key].push(entry);
      }
    }
  }
  return { options, errors };
}

module.exports = { AGENTS, loadDeclarations, loadAgentOptions, checkDeclaration };
