/**
 * Compresses an image File by resizing it so its longest edge is at most `maxDimension`
 * and encoding it as a JPEG Blob with the specified quality.
 * Falls back gracefully if createImageBitmap or canvas compression fails on mobile devices.
 */
export async function compressImage(
  file: File,
  maxDimension = 800,
  quality = 0.65,
): Promise<Blob> {
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file, {
        resizeWidth: maxDimension,
        resizeQuality: 'medium',
      });
    } catch {
      try {
        bitmap = await createImageBitmap(file);
      } catch {
        bitmap = null;
      }
    }
    if (bitmap) {
      try {
        return await renderToJpegBlob(
          bitmap,
          bitmap.width,
          bitmap.height,
          maxDimension,
          quality,
        );
      } finally {
        bitmap.close?.();
      }
    }
  }

  return await compressViaImageElement(file, maxDimension, quality);
}

function compressViaImageElement(
  file: File,
  maxDimension: number,
  quality: number,
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      renderToJpegBlob(
        img,
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        maxDimension,
        quality,
      )
        .then(resolve)
        .catch(reject);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Não foi possível carregar a imagem selecionada.'));
    };

    img.src = objectUrl;
  });
}

function renderToJpegBlob(
  source: CanvasImageSource,
  width: number,
  height: number,
  maxDimension: number,
  quality: number,
): Promise<Blob> {
  const scale = Math.min(1, maxDimension / Math.max(width, height, 1));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('Contexto Canvas 2D indisponível neste dispositivo.'));
  }

  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Falha ao comprimir a imagem para JPEG.'));
        }
      },
      'image/jpeg',
      quality,
    );
  });
}
