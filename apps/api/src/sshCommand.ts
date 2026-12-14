import os from "node:os";
import path from "node:path";

export interface SshTarget {
  host: string;
  port: number;
  username: string;
  identityFile: string;
}

export function expandHome(filePath: string): string {
  if (!filePath) return "";
  if (filePath === "~") return os.homedir();
  if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

export function buildSshArgs(server: SshTarget): string[] {
  const args = [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=15",
    "-o",
    "ServerAliveInterval=30",
    "-T",
    "-p",
    String(server.port),
  ];

  const identityFile = expandHome(server.identityFile.trim());
  if (identityFile) {
    args.push("-i", identityFile);
  }

  args.push(`${server.username}@${server.host}`, "bash -s");
  return args;
}
