/**
 * Leichtgewichtige, client-seitige 0-€-Bildpipeline für Profilbilder:
 * - Schneidet Bilder zentriert quadratisch (1:1) zu
 * - Skaliert einheitlich auf 256×256 px
 * - Konvertiert zu WebP (Fallback JPEG) (~15–35 KB)
 * - Entfernt durch das Canvas-Rendering automatisch sämtliche EXIF-/GPS-Metadaten
 */

export const MAX_RAW_AVATAR_BYTES = 15 * 1024 * 1024; // 15 MB Rohdatei (Smartphone-Foto)
export const MAX_PROCESSED_AVATAR_BYTES = 512 * 1024; // 512 KB Server-Limit
export const AVATAR_DIMENSION_PX = 256;

function canvasToBlob(
	canvas: HTMLCanvasElement,
	type: string,
	quality: number,
): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), type, quality);
	});
}

async function decodeImageSource(file: File): Promise<{
	source: CanvasImageSource;
	width: number;
	height: number;
	cleanup: () => void;
}> {
	if (typeof createImageBitmap === 'function') {
		try {
			const bitmap = await createImageBitmap(file);
			return {
				source: bitmap,
				width: bitmap.width,
				height: bitmap.height,
				cleanup: () => bitmap.close(),
			};
		} catch {
			// Fallback auf HTMLImageElement (z. B. bestimmte Browser-Codecs)
		}
	}

	const objectUrl = URL.createObjectURL(file);
	try {
		const img = await new Promise<HTMLImageElement>((resolve, reject) => {
			const el = new Image();
			el.onload = () => resolve(el);
			el.onerror = () =>
				reject(new Error('Das gewählte Bild konnte nicht gelesen werden.'));
			el.src = objectUrl;
		});
		return {
			source: img,
			width: img.naturalWidth,
			height: img.naturalHeight,
			cleanup: () => URL.revokeObjectURL(objectUrl),
		};
	} catch (err) {
		URL.revokeObjectURL(objectUrl);
		throw err;
	}
}

export async function prepareAvatarImage(file: File): Promise<File> {
	if (file.size === 0) {
		throw new Error('Die ausgewählte Datei ist leer.');
	}
	if (file.size > MAX_RAW_AVATAR_BYTES) {
		throw new Error('Bitte wähle ein Bild unter 15 MB aus.');
	}
	if (
		file.type === 'image/svg+xml' ||
		(file.type !== '' && !file.type.startsWith('image/'))
	) {
		throw new Error(
			'Bitte wähle eine gültige Bilddatei (JPEG, PNG, WebP oder HEIC) aus.',
		);
	}

	const decoded = await decodeImageSource(file);
	try {
		if (decoded.width <= 0 || decoded.height <= 0) {
			throw new Error('Ungültige Bildabmessungen.');
		}

		const side = Math.min(decoded.width, decoded.height);
		const sx = Math.floor((decoded.width - side) / 2);
		const sy = Math.floor((decoded.height - side) / 2);

		const canvas = document.createElement('canvas');
		canvas.width = AVATAR_DIMENSION_PX;
		canvas.height = AVATAR_DIMENSION_PX;

		const ctx = canvas.getContext('2d');
		if (!ctx) {
			throw new Error('Bildverarbeitung im Browser nicht verfügbar.');
		}

		// Weißer Hintergrund für transparente PNGs (verhindert schwarze Ränder im JPEG-Fallback)
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, AVATAR_DIMENSION_PX, AVATAR_DIMENSION_PX);
		ctx.imageSmoothingEnabled = true;
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(
			decoded.source,
			sx,
			sy,
			side,
			side,
			0,
			0,
			AVATAR_DIMENSION_PX,
			AVATAR_DIMENSION_PX,
		);

		let blob = await canvasToBlob(canvas, 'image/webp', 0.82);
		if (!blob || blob.type !== 'image/webp') {
			blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
		}
		if (!blob) {
			throw new Error('Das Bild konnte nicht komprimiert werden.');
		}
		if (blob.size > MAX_PROCESSED_AVATAR_BYTES) {
			blob = await canvasToBlob(canvas, 'image/jpeg', 0.7);
		}
		if (!blob || blob.size > MAX_PROCESSED_AVATAR_BYTES) {
			throw new Error('Das komprimierte Bild ist noch zu groß (max. 512 KB).');
		}

		const isWebp = blob.type === 'image/webp';
		return new File([blob], isWebp ? 'avatar.webp' : 'avatar.jpg', {
			type: isWebp ? 'image/webp' : 'image/jpeg',
		});
	} finally {
		decoded.cleanup();
	}
}
