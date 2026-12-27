// Stdio JSON-RPC mock Lean 4 LSP server for automated tests.
let rxBuffer = Buffer.alloc(0);
const docs = new Map();

function send(msg) {
  const body = JSON.stringify(msg);
  const len = Buffer.byteLength(body, 'utf8');
  process.stdout.write(`Content-Length: ${len}\r\n\r\n${body}`, 'utf8');
}

function sendNotification(method, params) {
  send({ jsonrpc: '2.0', method, params });
}

function analyzeText(text) {
  const diagnostics = [];
  const lines = String(text || '').split(/\r?\n/);

  lines.forEach((line, idx) => {
    if (line.includes('-- ERROR_AT_LINE')) {
      diagnostics.push({
        range: { start: { line: idx, character: 0 }, end: { line: idx, character: 10 } },
        severity: 1,
        message: 'type mismatch ∀ ℕ → ℕ',
      });
    }
    if (/\bsorry\b/.test(line) && !line.trim().startsWith('--')) {
      diagnostics.push({
        range: { start: { line: idx, character: 0 }, end: { line: idx, character: line.length } },
        severity: 2,
        message: "declaration uses 'sorry'",
      });
    }
  });

  return diagnostics;
}

function publishDoc(uri, version, text) {
  if (text.includes('-- CRASH_ON_SYNC')) {
    process.exit(42);
  }
  docs.set(uri, { version, text });
  sendNotification('$/lean/fileProgress', {
    textDocument: { uri, version },
    processing: [{ range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } }, kind: 1 }],
  });
  if (text.includes('-- MOCK_STALLED_ELABORATION')) {
    // Keep the progress range active. Optionally publish a partial warning
    // but never tell the client that elaboration completed.
    if (text.includes('-- MOCK_PARTIAL_WARNING')) {
      sendNotification('textDocument/publishDiagnostics', {
        uri,
        version,
        diagnostics: [{
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
          severity: 2,
          message: 'mock partial warning',
        }],
      });
    }
    return;
  }
  setTimeout(() => {
    sendNotification('textDocument/publishDiagnostics', {
      uri,
      version,
      diagnostics: analyzeText(text),
    });
    sendNotification('$/lean/fileProgress', {
      textDocument: { uri, version },
      processing: [],
    });
  }, 15);
}

function handleMessage(msg) {
  if (msg.method === 'initialize') {
    if (process.argv.includes('--ignore-initialize')) return;
    if (process.argv.includes('--reject-initialize')) {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: 'mock initialize rejected' } });
      return;
    }
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        capabilities: {
          textDocumentSync: 1,
          hoverProvider: true,
        },
      },
    });
    return;
  }

  if (msg.method === 'initialized') return;

  if (msg.method === 'textDocument/didOpen') {
    const td = msg.params?.textDocument;
    if (td) publishDoc(td.uri, td.version, td.text || '');
    return;
  }

  if (msg.method === 'textDocument/didChange') {
    const td = msg.params?.textDocument;
    const text = msg.params?.contentChanges?.[0]?.text ?? '';
    if (td) publishDoc(td.uri, td.version, text);
    return;
  }

  if (msg.method === 'textDocument/didClose') {
    const uri = msg.params?.textDocument?.uri;
    if (uri) docs.delete(uri);
    return;
  }

  if (msg.method === '$/lean/plainGoal') {
    const uri = msg.params?.textDocument?.uri;
    const text = docs.get(uri)?.text || '';
    if (text.includes('-- NO_TACTIC_GOAL')) {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
      return;
    }
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        goals: ['n : ℕ\n⊢ n + 0 = n'],
        rendered: '```lean\nn : ℕ\n⊢ n + 0 = n\n```',
      },
    });
    return;
  }

  if (msg.method === '$/lean/plainTermGoal') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        goal: '∀ (n : ℕ), n + 0 = n',
      },
    });
    return;
  }

  if (msg.method === 'textDocument/hover') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        contents: {
          kind: 'markdown',
          value: '```lean\nNat.add_zero (n : ℕ) : n + 0 = n\n```\nAdditive identity on ℕ.',
        },
      },
    });
    return;
  }

  if (msg.method === 'shutdown') {
    send({ jsonrpc: '2.0', id: msg.id, result: null });
    return;
  }

  if (msg.method === 'exit') {
    process.exit(0);
  }

  if (Object.hasOwn(msg, 'id')) {
    send({ jsonrpc: '2.0', id: msg.id, result: null });
  }
}

process.stdin.on('data', (chunk) => {
  rxBuffer = Buffer.concat([rxBuffer, chunk]);
  while (rxBuffer.length > 0) {
    const headerEnd = rxBuffer.indexOf(Buffer.from('\r\n\r\n', 'ascii'));
    if (headerEnd === -1) break;
    const header = rxBuffer.subarray(0, headerEnd).toString('ascii');
    const match = /content-length:\s*(\d+)/i.exec(header);
    if (!match) {
      rxBuffer = rxBuffer.subarray(headerEnd + 4);
      continue;
    }
    const len = Number.parseInt(match[1], 10);
    const bodyStart = headerEnd + 4;
    if (rxBuffer.length < bodyStart + len) break;
    const body = rxBuffer.subarray(bodyStart, bodyStart + len).toString('utf8');
    rxBuffer = rxBuffer.subarray(bodyStart + len);
    handleMessage(JSON.parse(body));
  }
});
