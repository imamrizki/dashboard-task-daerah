export interface MockSftp {
  port: number
  home: string
  nodes: Map<string, { type: 'file' | 'dir' | 'link'; data?: Buffer; mode: number; mtime: number }>
  log: { logins: string[]; ops: [string, string][] }
  put(path: string, content: string | Buffer, mode?: number): void
  mkdirp(path: string): void
  link(path: string, target: string): void
  read(path: string): string | undefined
  mode(path: string): number | undefined
  exists(path: string): boolean
  close(): Promise<void>
}

export function startMockSftp(opts?: { user?: string; pass?: string; home?: string }): Promise<MockSftp>
