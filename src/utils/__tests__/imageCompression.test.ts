import { describe, it, expect, vi, afterEach } from 'vitest';
import { compressImage } from '../imageCompression';

describe('compressImage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('scales down an image exceeding maxDimension proportionally and outputs JPEG blob', async () => {
    const mockClose = vi.fn();
    const createImageBitmapMock = vi.fn().mockResolvedValue({
      width: 2400,
      height: 1200,
      close: mockClose,
    });
    vi.stubGlobal('createImageBitmap', createImageBitmapMock);

    const drawImageMock = vi.fn();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({
        drawImage: drawImageMock,
      } as unknown as CanvasRenderingContext2D);

    const expectedBlob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
    const toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation(function (this: HTMLCanvasElement, callback) {
        expect(this.width).toBe(1200);
        expect(this.height).toBe(600);
        callback(expectedBlob);
      });

    const inputFile = new File(['raw-image'], 'pallet.png', { type: 'image/png' });
    const result = await compressImage(inputFile, 1200, 0.75);

    expect(result).toBe(expectedBlob);
    expect(createImageBitmapMock).toHaveBeenCalledWith(inputFile, {
      resizeWidth: 1200,
      resizeQuality: 'medium',
    });
    expect(getContextSpy).toHaveBeenCalledWith('2d');
    expect(drawImageMock).toHaveBeenCalledWith(
      expect.objectContaining({ width: 2400, height: 1200 }),
      0,
      0,
      1200,
      600,
    );
    expect(toBlobSpy).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.75);
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it('keeps original dimensions when image is smaller than maxDimension', async () => {
    const mockClose = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({
        width: 800,
        height: 600,
        close: mockClose,
      }),
    );

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);

    const expectedBlob = new Blob(['small-jpeg'], { type: 'image/jpeg' });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      callback,
    ) {
      expect(this.width).toBe(800);
      expect(this.height).toBe(600);
      callback(expectedBlob);
    });

    const inputFile = new File(['small'], 'small.jpg', { type: 'image/jpeg' });
    const result = await compressImage(inputFile, 1200, 0.8);

    expect(result).toBe(expectedBlob);
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it('rejects when canvas 2D context is unavailable', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({
        width: 400,
        height: 300,
        close: vi.fn(),
      }),
    );

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    const inputFile = new File(['img'], 'test.jpg', { type: 'image/jpeg' });
    await expect(compressImage(inputFile)).rejects.toThrow(/canvas/i);
  });
});
