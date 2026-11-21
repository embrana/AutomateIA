#!/usr/bin/env node

import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const fixtureDir = path.join(repoRoot, 'scripts', 'fixtures', 'mock-jira');
const outputRoot = path.join(repoRoot, 'demo-output', 'jira-codex-ide');
const worklogsPath = path.join(outputRoot, 'mock-jira-worklogs.json');
const commentsPath = path.join(outputRoot, 'mock-jira-comments.json');
const issuesPath = path.join(outputRoot, 'mock-jira-issues.json');
const summaryPath = path.join(outputRoot, 'README.md');

async function loadIssues() {
  const entries = await fs.readdir(fixtureDir, { withFileTypes: true });
  const issues = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.issue.json')) {
      continue;
    }
    const raw = await fs.readFile(path.join(fixtureDir, entry.name), 'utf8');
    issues.push(JSON.parse(raw));
  }

  if (issues.length === 0) {
    throw new Error(`No mock Jira issue fixtures found in ${fixtureDir}`);
  }

  return issues;
}

function createMockJiraServer(issues) {
  const worklogs = [];
  const comments = [];
  const issueMap = new Map(issues.map((issue) => [issue.key, issue]));

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = url.pathname;
      res.setHeader('Content-Type', 'application/json');

      if (req.method === 'POST' && pathname === '/rest/api/3/search/jql') {
        res.writeHead(200);
        res.end(JSON.stringify({ issues }));
        return;
      }

      const issueMatch = pathname.match(/^\/rest\/api\/3\/issue\/([^/]+)$/);
      if (req.method === 'GET' && issueMatch) {
        const key = decodeURIComponent(issueMatch[1]);
        const issue = issueMap.get(key);
        if (!issue) {
          res.writeHead(404);
          res.end(JSON.stringify({ error: 'issue_not_found', key }));
          return;
        }
        res.writeHead(200);
        res.end(JSON.stringify(issue));
        return;
      }

      const worklogMatch = pathname.match(/^\/rest\/api\/3\/issue\/([^/]+)\/worklog$/);
      if (req.method === 'POST' && worklogMatch) {
        const key = decodeURIComponent(worklogMatch[1]);
        const issue = issueMap.get(key);
        if (!issue) {
          res.writeHead(404);
          res.end(JSON.stringify({ error: 'issue_not_found', key }));
          return;
        }
        const payload = body ? JSON.parse(body) : {};
        const worklog = {
          id: `demo-worklog-${worklogs.length + 1}`,
          issueId: issue.id,
          issueKey: issue.key,
          ...payload,
        };
        worklogs.push(worklog);
        res.writeHead(201);
        res.end(JSON.stringify(worklog));
        return;
      }

      const commentMatch = pathname.match(/^\/rest\/api\/3\/issue\/([^/]+)\/comment$/);
      if (req.method === 'POST' && commentMatch) {
        const key = decodeURIComponent(commentMatch[1]);
        const issue = issueMap.get(key);
        if (!issue) {
          res.writeHead(404);
          res.end(JSON.stringify({ error: 'issue_not_found', key }));
          return;
        }
        const payload = body ? JSON.parse(body) : {};
        const comment = {
          id: `demo-comment-${comments.length + 1}`,
          issueId: issue.id,
          issueKey: issue.key,
          ...payload,
        };
        comments.push(comment);
        res.writeHead(201);
        res.end(JSON.stringify(comment));
        return;
      }

      if (req.method === 'GET' && pathname === '/_sandbox/issues') {
        res.writeHead(200);
        res.end(JSON.stringify(issues, null, 2));
        return;
      }

      if (req.method === 'GET' && pathname === '/_sandbox/worklogs') {
        res.writeHead(200);
        res.end(JSON.stringify(worklogs, null, 2));
        return;
      }

      if (req.method === 'GET' && pathname === '/_sandbox/comments') {
        res.writeHead(200);
        res.end(JSON.stringify(comments, null, 2));
        return;
      }

      res.writeHead(404);
      res.end(JSON.stringify({ error: 'not_found', method: req.method, path: pathname }));
    });
  });

  return { server, worklogs, comments };
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Could not resolve mock Jira address'));
        return;
      }
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

async function persistSummary({ issues, worklogs, comments, mockJiraUrl }) {
  await fs.mkdir(outputRoot, { recursive: true });
  await fs.writeFile(issuesPath, `${JSON.stringify(issues, null, 2)}\n`, 'utf8');
  await fs.writeFile(worklogsPath, `${JSON.stringify(worklogs, null, 2)}\n`, 'utf8');
  await fs.writeFile(commentsPath, `${JSON.stringify(comments, null, 2)}\n`, 'utf8');
  await fs.writeFile(summaryPath, `# Codex IDE Jira Workflow Sandbox

This sandbox is designed for running the Jira + OPSX + runtime flow from the OpenSpec repo root inside Codex IDE.

## Mock Jira base URL

\`${mockJiraUrl}\`

## Important

- Use the OpenSpec repo root as the working directory.
- Create the Jira-backed session in this same workspace.
- Use slash commands such as \`/opsx-explore\` inside Codex chat, not in the terminal.

## Recommended terminal commands

\`\`\`bash
osj config set jira.base_url ${mockJiraUrl}
osj config set jira.email demo@example.com
osj config set jira.api_token demo-token
osj config set worklog.rounding minute
osj config set worklog.min_seconds 60
osj tickets
osj purpose --jira PROJ-201 --import-ticket
osj runtime status
osj runtime explain
osj opsx track explore
osj opsx track propose discovery
osj opsx create-change runtime-artifacts-monitoring
\`\`\`

## Recommended Codex prompts

- \`/opsx-explore revisa el ticket importado PROJ-201 y detecta vacios o TBDs funcionales\`
- \`/opsx-explore inspecciona el repo y dime que constraints tecnicos relevantes ves para implementar osj runtime artifacts\`
- \`/opsx-propose propone la mejor version de la spec raiz para PROJ-201 preservando los TBDs que no deban inventarse\`

## Sandbox inspection endpoints

- \`${mockJiraUrl}/_sandbox/issues\`
- \`${mockJiraUrl}/_sandbox/worklogs\`
- \`${mockJiraUrl}/_sandbox/comments\`
`, 'utf8');
}

function printInstructions({ mockJiraUrl }) {
  console.log('Codex IDE Jira workflow sandbox');
  console.log(`Repo root workspace: ${repoRoot}`);
  console.log(`Mock Jira: ${mockJiraUrl}`);
  console.log('');
  console.log('Use the OpenSpec repo root in both terminal and Codex IDE.');
  console.log('Do not create the session in a nested sandbox folder if you want /opsx-* slash commands to attach to it.');
  console.log('');
  console.log('Recommended terminal commands:');
  console.log(`osj config set jira.base_url ${mockJiraUrl}`);
  console.log('osj config set jira.email demo@example.com');
  console.log('osj config set jira.api_token demo-token');
  console.log('osj config set worklog.rounding minute');
  console.log('osj config set worklog.min_seconds 60');
  console.log('osj tickets');
  console.log('osj purpose --jira PROJ-201 --import-ticket');
  console.log('osj runtime status');
  console.log('osj runtime explain');
  console.log('osj opsx track explore');
  console.log('osj opsx track propose discovery');
  console.log('osj opsx create-change runtime-artifacts-monitoring');
  console.log('');
  console.log('Recommended Codex IDE prompts:');
  console.log('/opsx-explore revisa el ticket importado PROJ-201 y detecta vacios o TBDs funcionales');
  console.log('/opsx-explore inspecciona el repo y dime que constraints tecnicos relevantes ves para implementar osj runtime artifacts');
  console.log('/opsx-propose propone la mejor version de la spec raiz para PROJ-201 preservando los TBDs que no deban inventarse');
  console.log('');
  console.log('Important notes:');
  console.log('- `/opsx-explore` and `/opsx-propose` are Codex slash commands, not shell commands.');
  console.log('- If another session is active in this repo root, close or cancel it first.');
  console.log('- If you do not want the test change tracked by git, add it to `.git/info/exclude` before `osj opsx create-change`.');
  console.log('');
  console.log(`Sandbox inspection endpoints:`);
  console.log(`- ${mockJiraUrl}/_sandbox/issues`);
  console.log(`- ${mockJiraUrl}/_sandbox/worklogs`);
  console.log(`- ${mockJiraUrl}/_sandbox/comments`);
  console.log('');
  console.log('Press Ctrl+C when you are done. Captured worklogs/comments will be written under demo-output/jira-codex-ide/.');
}

async function main() {
  await fs.rm(outputRoot, { recursive: true, force: true });
  const issues = await loadIssues();
  const { server, worklogs, comments } = createMockJiraServer(issues);
  const mockJiraUrl = await listen(server);

  await persistSummary({ issues, worklogs, comments, mockJiraUrl });
  printInstructions({ mockJiraUrl });

  const shutdown = async (signal) => {
    console.log(`\nReceived ${signal}. Writing sandbox results...`);
    await persistSummary({ issues, worklogs, comments, mockJiraUrl });
    await close(server);
    console.log(`Sandbox data written to ${outputRoot}`);
    process.exit(0);
  };

  process.on('SIGINT', () => {
    shutdown('SIGINT').catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
  });

  process.on('SIGTERM', () => {
    shutdown('SIGTERM').catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
  });
}

main().catch((error) => {
  console.error(`\nCodex IDE Jira workflow sandbox failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
