import { spawn } from "node:child_process";
import fs from "node:fs";
import { Client, type ClientChannel, type ConnectConfig } from "ssh2";
import { buildSshArgs, expandHome } from "./sshCommand.js";

const SSH_BIN = () => process.env.SSH_BIN || "ssh";

export interface SshScriptOptions {
  host: string;
  port: number;
  username: string;
  identityFile: string;
  password?: string;
  script: string;
  timeoutMs: number;
  onChunk: (type: "stdout" | "stderr", data: string) => void;
  canWrite?: () => boolean;
  onDrainReady?: (resume: () => void) => void;
}

export interface SshScriptResult {
  code: number | null;
  signal: string | null;
  timedOut: boolean;
  aborted: boolean;
  error?: string;
}

export interface RunningSshHandle {
  abort: () => void;
  done: Promise<SshScriptResult>;
}

/**
 * Execute a bash script on a remote server via ssh2 (password auth) or OpenSSH
 * (key/agent auth), returning an abort handle and completion promise.
 */
export function executeSshScript(options: SshScriptOptions): RunningSshHandle {
  const {
    host,
    port,
    username,
    identityFile,
    password,
    script,
    timeoutMs,
    onChunk,
  } = options;

  let aborted = false;
  let timedOut = false;
  let settled = false;
  let timer: NodeJS.Timeout | undefined;
  let abortImpl = () => {
    aborted = true;
  };

  const done = new Promise<SshScriptResult>((resolve) => {
    function settle(result: SshScriptResult) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    }

    if (password) {
      const client = new Client();
      let activeStream: ClientChannel | null = null;
      let exitCode: number | null = null;
      let exitSignal: string | null = null;
      let lastError: string | undefined;

      abortImpl = () => {
        if (aborted || settled) return;
        aborted = true;
        try {
          activeStream?.close();
        } catch {
          // ignore close errors during abort
        }
        client.end();
      };

      timer = setTimeout(() => {
        timedOut = true;
        try {
          activeStream?.close();
        } catch {
          // ignore close errors on timeout
        }
        client.end();
      }, timeoutMs);

      client.on(
        "keyboard-interactive",
        (_name, _instructions, _lang, prompts, respond) => {
          respond(prompts.map(() => password));
        }
      );

      client.on("ready", () => {
        if (aborted || timedOut) {
          client.end();
          return;
        }
        client.exec("bash -s", (err, stream) => {
          if (err) {
            lastError = err.message;
            client.end();
            settle({
              code: -1,
              signal: null,
              timedOut,
              aborted,
              error: err.message,
            });
            return;
          }

          activeStream = stream;
          stream.setEncoding("utf8");
          stream.stderr.setEncoding("utf8");

          stream.on("data", (chunk: string) => onChunk("stdout", chunk));
          stream.stderr.on("data", (chunk: string) => onChunk("stderr", chunk));

          stream.on("exit", (code: number | null, signal: string | null) => {
            exitCode = code;
            exitSignal = signal;
          });

          stream.on(
            "close",
            (code: number | null | undefined, signal: string | undefined) => {
              client.end();
              settle({
                code: code ?? exitCode ?? -1,
                signal: signal ?? exitSignal ?? null,
                timedOut,
                aborted,
                error: lastError,
              });
            }
          );

          stream.end(script);
        });
      });

      client.on("error", (err) => {
        lastError = err.message;
        client.end();
        settle({
          code: -1,
          signal: null,
          timedOut,
          aborted,
          error: err.message,
        });
      });

      client.on("close", () => {
        settle({
          code: exitCode ?? -1,
          signal: exitSignal ?? null,
          timedOut,
          aborted,
          error: lastError,
        });
      });

      const connectConfig: ConnectConfig = {
        host,
        port,
        username,
        password,
        tryKeyboard: true,
        readyTimeout: Math.min(15_000, timeoutMs),
        keepaliveInterval: 30_000,
      };

      const keyPath = identityFile.trim();
      if (keyPath) {
        try {
          connectConfig.privateKey = fs.readFileSync(expandHome(keyPath));
        } catch {
          // Fall back to password auth if key file cannot be read
        }
      }

      client.connect(connectConfig);
      return;
    }

    const child = spawn(
      SSH_BIN(),
      buildSshArgs({ host, port, username, identityFile }),
      { windowsHide: true }
    );
    let lastError: string | undefined;

    abortImpl = () => {
      if (aborted || settled) return;
      aborted = true;
      child.kill();
    };

    timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => onChunk("stdout", chunk));
    child.stderr.on("data", (chunk: string) => onChunk("stderr", chunk));

    child.on("error", (err) => {
      lastError = err.message;
      settle({
        code: -1,
        signal: null,
        timedOut,
        aborted,
        error: err.message,
      });
    });

    child.on("close", (code, signal) => {
      settle({
        code: code ?? -1,
        signal: signal ?? null,
        timedOut,
        aborted,
        error: lastError,
      });
    });

    child.stdin.on("error", () => {
      // ssh exited before the script could be written
    });
    child.stdin.end(script);
  });

  return {
    abort: () => abortImpl(),
    done,
  };
}
