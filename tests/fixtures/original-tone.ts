// Original synthetic tone generated for this test. No third-party recording.
export function originalTone(durationSeconds = 0.1) {
  const sampleRate = 8000,
    samples = Math.round(sampleRate * durationSeconds),
    bytes = samples * 2
  const buffer = Buffer.alloc(44 + bytes)
  buffer.write('RIFF')
  buffer.writeUInt32LE(36 + bytes, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(bytes, 40)
  for (let index = 0; index < samples; index++)
    buffer.writeInt16LE(
      Math.round(1800 * Math.sin((index * 2 * Math.PI * 440) / sampleRate)),
      44 + index * 2,
    )
  return buffer
}
