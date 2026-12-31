/*
 * The room in which the miniature stands: light from all sides, and the wood of the table.
 *
 * The light comes from a photograph of a real room with its true range of brightness (HDRI): "Lebombo" from Poly Haven. The table is
 * their "Oak Veneer 01". Both are in the public domain (CC0).
 */

import type { Gpu, Resources } from '../../core/gpu';
import roomUrl from './room.webp?url';
import woodUrl from './wood.webp?url';
import detailUrl from './wooddetail.webp?url';

/** Number of ever smaller copies of a texture, down to 4 pixels. */
const levels = (width: number, height: number) => Math.log2(Math.min(width, height)) - 1;

const load = async (url: string) => (await fetch(url)).blob();

/** A number as a 16-bit float. Only for values from 0 to 65504; tiny ones become 0. */
const scratch = new DataView(new ArrayBuffer(4));
const toHalf = (value: number) => {
  scratch.setFloat32(0, value);
  return Math.max((scratch.getUint32(0) >> 13) - 0x1c000, 0);
};

/** A picture with smaller copies of itself, so that it does not flicker from afar. */
async function pictureTexture(gpu: Gpu, url: string, format: GPUTextureFormat): Promise<GPUTextureView> {
  const blob = await load(url);
  const picture = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  const { width, height } = picture;
  const mipLevelCount = levels(width, height);
  const texture = gpu.device.createTexture({
    label: 'wood',
    size: [width, height],
    format,
    mipLevelCount,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  await Promise.all(
    Array.from({ length: mipLevelCount }, async (_, mipLevel) => {
      const size = [width >> mipLevel, height >> mipLevel] as const;
      const source = mipLevel
        ? await createImageBitmap(picture, { resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'high' })
        : picture;
      gpu.device.queue.copyExternalImageToTexture({ source }, { texture, mipLevel }, size);
    }),
  );
  return texture.createView();
}

/** The light of the room by direction. The smaller copies are blurred, which is what a rough surface reflects. */
async function lightTexture(gpu: Gpu, url: string): Promise<GPUTextureView> {
  const picture = await createImageBitmap(await load(url), { colorSpaceConversion: 'none' });
  let { width, height } = picture;
  const context = new OffscreenCanvas(width, height).getContext('2d')!;
  context.drawImage(picture, 0, 0);

  // The file holds sqrt(light / (1 + light)), which fits a window into the same 8 bits as a dark corner.
  let light = Float32Array.from(context.getImageData(0, 0, width, height).data, (value) => {
    const share = (value / 255) ** 2;
    return share / Math.max(1 - share, 0.02);
  });

  const mipLevelCount = levels(width, height);
  const texture = gpu.device.createTexture({
    label: 'room',
    size: [width, height],
    format: 'rgba16float',
    mipLevelCount,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  for (let mipLevel = 0; mipLevel < mipLevelCount; mipLevel++) {
    const texels = Uint16Array.from(light, toHalf);
    gpu.device.queue.writeTexture({ texture, mipLevel }, texels, { bytesPerRow: width * 8 }, [width, height]);

    // Average four neighbours.
    const wide = width;
    const full = light;
    width >>= 1;
    height >>= 1;
    light = new Float32Array(width * height * 4);
    for (let i = 0; i < light.length; i++) {
      const x = (i >> 2) % width;
      const y = Math.floor((i >> 2) / width);
      const from = 4 * (2 * y * wide + 2 * x) + (i & 3);
      light[i] = 0.25 * (full[from]! + full[from + 4]! + full[from + 4 * wide]! + full[from + 4 * wide + 4]!);
    }
  }
  return texture.createView();
}

/** Everything that stage.wgsl and table.wgsl bind. */
export async function loadRoom(gpu: Gpu): Promise<Resources> {
  const [roomTexture, woodTexture, woodDetailTexture] = await Promise.all([
    lightTexture(gpu, roomUrl),
    pictureTexture(gpu, woodUrl, 'rgba8unorm-srgb'),
    pictureTexture(gpu, detailUrl, 'rgba8unorm'),
  ]);
  const roomSampler = gpu.device.createSampler({
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    maxAnisotropy: 8,
  });
  return { roomTexture, woodTexture, woodDetailTexture, roomSampler };
}
