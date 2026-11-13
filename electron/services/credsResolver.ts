import type { SftpConnectReq } from '../../shared/types'
import { AppError } from './errors'
import { validHost, validPort, validUser } from './ssh'
import * as V from './vaultService'

export interface ResolvedCreds {
  username: string
  password: string
  privateKeyPath: string
  passphrase: string
}

// Dipakai SFTP dan terminal: vault wajib terbuka (juga untuk isian manual); isian manual menimpa nilai vault.
export function resolveCreds(req: SftpConnectReq): ResolvedCreds {
  V.requireUnlocked()
  if (!validHost(req?.host) || !Number.isInteger(req.port) || !validPort(req.port)) throw new AppError('INVALID', 'Host/port tidak valid.')
  if (req.hostId !== `${req.host}:${req.port}`) throw new AppError('INVALID', 'ID host tidak sesuai.')

  const saved = V.getCred(req.hostId)
  const username = req.username || saved?.username || ''
  if (!validUser(username)) throw new AppError('NEED_CREDS', 'Username belum diisi / tidak valid.')
  return {
    username,
    password: req.password || saved?.password || '',
    privateKeyPath: req.privateKeyPath || saved?.privateKeyPath || '',
    passphrase: req.passphrase || saved?.passphrase || ''
  }
}
