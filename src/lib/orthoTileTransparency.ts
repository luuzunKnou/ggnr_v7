/**
 * 정사 JPEG 타일의 영상 밖 검정(nodata 0) → 투명 WebP.
 * 테두리와 이어진 검정만 지워 영상 안 그림자는 유지한다.
 */

/** JPEG 압축으로 0이 조금 흔들리므로 여유값 */
const NEAR_BLACK_MAX = 12;
const WEBP_QUALITY = 88;

type CanvasModule = typeof import('@napi-rs/canvas');
let canvasModPromise: Promise<CanvasModule> | null = null;

function loadCanvas(): Promise<CanvasModule> {
  if (!canvasModPromise) canvasModPromise = import('@napi-rs/canvas');
  return canvasModPromise;
}

function isNearBlack(d: Uint8ClampedArray, i: number): boolean {
  return d[i] <= NEAR_BLACK_MAX && d[i + 1] <= NEAR_BLACK_MAX && d[i + 2] <= NEAR_BLACK_MAX;
}

/**
 * 테두리에 이어진 검은 영역이 없으면 null (원본 JPEG 그대로 사용).
 * 전부 검정이면 빈 버퍼를 돌려 호출측이 빈 타일로 처리하게 한다.
 */
export async function clearEdgeBlackToWebp(jpeg: Uint8Array): Promise<Buffer | null> {
  const { createCanvas, loadImage } = await loadCanvas();
  const img = await loadImage(Buffer.from(jpeg));
  const w = img.width;
  const h = img.height;
  if (!w || !h) return null;

  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, w, h);
  const d = imageData.data;

  const visited = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (x: number, y: number) => {
    const p = y * w + x;
    if (visited[p] || !isNearBlack(d, p * 4)) return;
    visited[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  if (!stack.length) return null;

  let cleared = 0;
  while (stack.length) {
    const p = stack.pop()!;
    d[p * 4 + 3] = 0;
    cleared++;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) seed(x - 1, y);
    if (x < w - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < h - 1) seed(x, y + 1);
  }
  if (cleared === w * h) return Buffer.alloc(0);

  ctx.putImageData(imageData, 0, 0);
  return canvas.encode('webp', WEBP_QUALITY);
}
