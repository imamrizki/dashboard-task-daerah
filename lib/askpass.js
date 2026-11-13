// Helper SSH_ASKPASS: dipanggil oleh ssh.exe saat butuh password/passphrase.
// Mengambil nilainya satu kali dari server lokal dashboard (token sekali pakai), tanpa menaruh password di disk/env/command line.
const url = process.env.DASH_ASKPASS_URL;
const prompt = process.argv.slice(2).join(' ');

(async () => {
  if (!url) process.exit(1);
  const kind = /passphrase/i.test(prompt) ? 'passphrase' : /password/i.test(prompt) ? 'password' : null;
  if (!kind) process.exit(1); // mis. prompt yes/no host key: jangan dijawab otomatis
  const res = await fetch(`${url}&kind=${kind}`);
  if (!res.ok) process.exit(1);
  process.stdout.write((await res.text()) + '\n');
})().catch(() => process.exit(1));
