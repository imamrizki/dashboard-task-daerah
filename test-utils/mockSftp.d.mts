export interface MockSftp {
  port: number
  home: string
  nodes: Map<string, { type: 'file' | 'dir' | 'link'; data?: Buffer; mode: number; mtime: number; uid?: number; gid?: number }>
  log: { logins: string[]; ops: [string, string][] }
  put(path: string, content: string | Buffer, mode?: number): void
  mkdirp(path: string): void
  link(path: string, target: string): void
  read(path: string): string | undefined
  mode(path: string): number | undefined
  owner(path: string): [number, number]
  setOwner(path: string, uid: number, gid: number): void
  exists(path: string): boolean
  close(): Promise<void>
}

// Host key ed25519 yang dijamin bisa diparse ssh2 (generateKeyPairSync bawaan kadang menghasilkan kunci rusak).
export function generateHostKey(): string

export function startMockSftp(opts?: { user?: string; pass?: string; home?: string }): Promise<MockSftp>
