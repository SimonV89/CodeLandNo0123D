import { Vector3 } from 'three';

export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const ground = 2.4;
export const tau = Math.PI * 2;
const encoder = new TextEncoder();

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (const byte of encoder.encode(text)) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}
export const unit = (key) => fnv1a(key) / 0x100000000;
export function noise(key) {
  let h = fnv1a(`atlas:${key}`);
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}
