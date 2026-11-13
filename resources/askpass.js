// Helper SSH_ASKPASS. Dipanggil oleh ssh.exe saat butuh password/passphrase, dijalankan lewat Electron
// (ELECTRON_RUN_AS_NODE=1), jadi PC pengguna tidak perlu memasang Node.js.
// Nilainya diambil SEKALI dari proses utama aplikasi lewat named pipe; tidak ada di disk, environment, atau command line.
'use strict'
const net = require('net')

const pipe = process.env.DASH_ASKPASS_PIPE
const token = process.env.DASH_ASKPASS_TOKEN
const prompt = process.argv.slice(2).join(' ')

// Prompt lain (mis. konfirmasi host key yes/no) tidak boleh dijawab otomatis.
const kind = /passphrase/i.test(prompt) ? 'passphrase' : /password/i.test(prompt) ? 'password' : null
if (!pipe || !token || !kind) process.exit(1)

const sock = net.connect(pipe)
let data = ''
sock.setEncoding('utf8')
sock.setTimeout(5000, () => {
  sock.destroy()
  process.exit(1)
})
sock.on('connect', () => sock.write(JSON.stringify({ token, kind }) + '\n'))
sock.on('data', (c) => (data += c))
sock.on('error', () => process.exit(1))
sock.on('close', () => {
  if (!data.startsWith('OK\n')) process.exit(1)
  process.stdout.write(data.slice(3) + '\n', () => process.exit(0))
})
