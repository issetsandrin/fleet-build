// Gera resources/icon.png (512x512, RGBA) sem dependências externas.
// Design: fundo #0b1120 com um anel esmeralda (#10b981) e ponto central.
const fs = require('fs')
const zlib = require('zlib')
const path = require('path')

const SIZE = 512
const cx = SIZE / 2
const cy = SIZE / 2

function rgba(r, g, b, a) {
  return [r, g, b, a]
}
const BG = rgba(0x0b, 0x11, 0x20, 255)
const FG = rgba(0x10, 0xb9, 0x81, 255)

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1))
let p = 0
for (let y = 0; y < SIZE; y++) {
  raw[p++] = 0 // filtro "none" por scanline
  for (let x = 0; x < SIZE; x++) {
    const d = Math.hypot(x - cx, y - cy)
    let c = BG
    // anel externo
    if (d <= 200 && d >= 150) c = FG
    // ponto central
    if (d <= 70) c = FG
    raw[p++] = c[0]
    raw[p++] = c[1]
    raw[p++] = c[2]
    raw[p++] = c[3]
  }
}

// CRC32
const crcTable = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
ihdr[10] = 0
ihdr[11] = 0
ihdr[12] = 0
const idat = zlib.deflateSync(raw)

const png = Buffer.concat([
  sig,
  chunk('IHDR', ihdr),
  chunk('IDAT', idat),
  chunk('IEND', Buffer.alloc(0))
])

const out = path.join(__dirname, '..', 'resources', 'icon.png')
fs.writeFileSync(out, png)
console.log('icon escrito em', out, '(', png.length, 'bytes )')
