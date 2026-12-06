import type { Photo } from '../lib/photo';
import { shootFrame } from '../lib/shoot';
import type { RehearsalVersion, Slot, TakeFixture } from '../model/types';
import type { FrameDesc } from '../model/types';

const cache = new Map<string, ReturnType<typeof shootFrame>>();

export function sampleShot(take: TakeFixture, version: RehearsalVersion, slot: Slot, frame: FrameDesc) {
  const key = [take.id, version.id, slot.id, frame.index, take.foreground.length].join('|');
  const hit = cache.get(key);
  if (hit) return hit;
  const shot = shootFrame(version, slot, frame.pose, take.foreground);
  if (cache.size > 48) cache.clear();
  cache.set(key, shot);
  return shot;
}

/** Render a downscaled photo once; memoised by take/frame. */
export function samplePreview(take: TakeFixture, version: RehearsalVersion, slot: Slot, frame: FrameDesc, width = 300, height = 169) {
  const key = ['thumb', take.id, version.id, slot.id, frame.index, width, height].join('|');
  const cached = previews.get(key);
  if (cached) return cached;
  const shot = sampleShot(take, version, slot, frame);
  const url = photoUrl(shot.photo, width, height);
  if (previews.size > 40) previews.clear();
  previews.set(key, url);
  return url;
}

const previews = new Map<string, string>();

export function photoUrl(photo: Photo, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const image = ctx.createImageData(width, height);
  const sx = photo.width / width, sy = photo.height / height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const px = Math.min(photo.width - 1, Math.floor(x * sx));
    const py = Math.min(photo.height - 1, Math.floor(y * sy));
    const src = (py * photo.width + px) * 4;
    const dst = (y * width + x) * 4;
    image.data[dst] = photo.data[src];
    image.data[dst + 1] = photo.data[src + 1];
    image.data[dst + 2] = photo.data[src + 2];
    image.data[dst + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

