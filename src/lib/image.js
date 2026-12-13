// Client-side compression: longest side 480px, JPEG ~0.7 quality (~30 KB).
const MAX = 480;

function drawScaled(source, w, h) {
  const scale = Math.min(1, MAX / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const toBlob = (canvas) => new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.7));

export async function compressFile(file) {
  const bmp = await createImageBitmap(file);
  return toBlob(drawScaled(bmp, bmp.width, bmp.height));
}

export function captureVideoBase64(video) {
  const canvas = drawScaled(video, video.videoWidth, video.videoHeight);
  return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
}

export async function captureVideoBlob(video) {
  return toBlob(drawScaled(video, video.videoWidth, video.videoHeight));
}
