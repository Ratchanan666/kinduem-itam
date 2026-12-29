const MAX_SIDE = 1600;

/**
 * Shrinks a photo in the browser before upload. Redrawing also drops hidden data
 * that phones put in photos, such as the place where the picture was taken.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const unreadable = () => new Error(`เปิดรูป "${file.name}" ไม่ได้ กรุณาใช้ไฟล์ JPG, PNG หรือ WebP`);
  const img = await createImageBitmap(file).catch(() => { throw unreadable(); });
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(unreadable())), 'image/jpeg', 0.85)
  );
}
