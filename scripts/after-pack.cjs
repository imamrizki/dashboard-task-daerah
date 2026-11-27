// Hook afterPack electron-builder: membuang berkas runtime Chromium yang tidak dipakai aplikasi ini
// sebelum installer/portable dibuat.
//
// dxcompiler.dll (~25 MB) dan dxil.dll hanya dipakai WebGPU (Dawn, backend D3D12). Aplikasi tidak memakai
// WebGPU/WebGL/canvas. d3dcompiler_47.dll dan SwiftShader TETAP disimpan: dipakai ANGLE untuk rendering GPU
// dan cadangan saat GPU tidak tersedia (mis. lewat RDP).
const fs = require('node:fs')
const path = require('node:path')

const UNUSED = ['dxcompiler.dll', 'dxil.dll']

exports.default = async function afterPack(ctx) {
  let saved = 0
  for (const name of UNUSED) {
    const file = path.join(ctx.appOutDir, name)
    if (!fs.existsSync(file)) continue
    saved += fs.statSync(file).size
    fs.rmSync(file)
  }
  console.log(`  • afterPack: membuang runtime tak terpakai (${(saved / 1048576).toFixed(1)} MB)`)
}
