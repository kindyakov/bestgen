export function silentMp3(frames: number) {
  const frameSize = 417;
  const sample = new Uint8Array(frameSize * frames);
  for (let frame = 0; frame < frames; frame++) {
    sample.set([0xff, 0xfb, 0x90, 0x00], frame * frameSize);
  }
  return sample;
}
