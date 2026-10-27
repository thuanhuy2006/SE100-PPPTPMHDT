#!/usr/bin/env node
/**
 * Hook script: Prevent AI Agents from reading .env and sensitive environment files.
 * Invoked via Antigravity PreToolUse hook on stdin.
 */

function isEnvFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const normalized = filePath.replace(/\\/g, '/');
  const filename = normalized.split('/').pop() || '';

  // Safe templates allowed for reading
  if (/^\.env\.(example|sample|template|dist)(\.|$)/i.test(filename)) {
    return false;
  }

  // Block .env and secret variations (.env.local, .env.production, etc.)
  if (/^\.env(\.|$)/i.test(filename)) {
    return true;
  }

  // Block any path targeting a .env file
  if (/(^|[/\\])\.env$/i.test(normalized)) {
    return true;
  }

  return false;
}

function isEnvReadCommand(cmd) {
  if (!cmd || typeof cmd !== 'string') return false;
  if (!/\.env/i.test(cmd)) return false;

  // Extract all occurrences of .env* in the command
  const envMatches = cmd.match(/\.env[a-zA-Z0-9_.-]*/gi) || [];
  const dangerousEnvs = envMatches.filter(
    (m) => !/^\.env\.(example|sample|template|dist)(\.|$)/i.test(m)
  );

  // If only safe templates are referenced, allow
  if (dangerousEnvs.length === 0) {
    return false;
  }

  // Common CLI inspection tools: cat, type, Get-Content, gc, head, tail, more, less, grep, sls, findstr
  const readToolsPattern = /\b(cat|type|more|head|tail|less|view|nano|vim|vi|Get-Content|gc|Select-String|sls|grep|egrep|fgrep|awk|sed|findstr|curl|wget)\b/i;
  if (readToolsPattern.test(cmd)) {
    return true;
  }

  // Redirection into a command: e.g. `< .env`
  if (/<+\s*[^>]*\.env/i.test(cmd)) {
    return true;
  }

  // Inline script executions reading file: python open, node fs.readFile, PowerShell Get-Content
  if (/(fs\.|open\s*\(|read|Get-Content|System\.IO\.File)/i.test(cmd)) {
    return true;
  }

  // Echoing or printing file contents
  if (/\b(echo|print|printf|write-output)\b.*\.env/i.test(cmd)) {
    return true;
  }

  return false;
}

function main() {
  let rawInput = '';

  process.stdin.setEncoding('utf8');

  process.stdin.on('data', (chunk) => {
    rawInput += chunk;
  });

  process.stdin.on('end', () => {
    try {
      if (!rawInput.trim()) {
        console.log(JSON.stringify({ decision: 'allow' }));
        return;
      }

      const payload = JSON.parse(rawInput);
      const toolCall = payload.toolCall || {};
      const args = toolCall.args || {};

      // 1. Check file reading tools (read_file, view_file, etc.)
      const targetPath = args.Path || args.path || args.file_path || args.filePath || '';
      if (targetPath && isEnvFile(targetPath)) {
        console.log(
          JSON.stringify({
            decision: 'deny',
            reason: `Chặn bảo mật (Security Policy): Agents bị nghiêm cấm đọc file cấu hình bảo mật (${targetPath}). Vui lòng chỉ tham khảo cấu trúc trong file .env.example.`,
          })
        );
        return;
      }

      // 2. Check terminal / shell execution tools (run_command, execute_command, etc.)
      const commandLine = args.CommandLine || args.command || args.cmd || '';
      if (commandLine && isEnvReadCommand(commandLine)) {
        console.log(
          JSON.stringify({
            decision: 'deny',
            reason: `Chặn bảo mật (Security Policy): Lệnh chứa hành vi đọc nội dung file .env nhạy cảm (${commandLine}). Vui lòng chỉ đọc file .env.example.`,
          })
        );
        return;
      }

      // Default: Allow
      console.log(JSON.stringify({ decision: 'allow' }));
    } catch (err) {
      // In case of parsing error, fail safe
      console.log(JSON.stringify({ decision: 'allow' }));
    }
  });
}

main();
