const sharp = require('sharp');

async function imageBytes(format = 'png', options = {}) {
	const {
		width = 48,
		height = 32,
		animated = false,
		alpha = true,
	} = options;
	const channels = alpha ? 4 : 3;
	const pixels = Buffer.alloc(width * height * channels);
	for (let index = 0; index < pixels.length; index += channels) {
		pixels[index] = index % 255;
		pixels[index + 1] = 90;
		pixels[index + 2] = 180;
		if (alpha) {
			pixels[index + 3] = 128;
		}
	}
	const pipeline = sharp(pixels, {
		raw: {
			width,
			height,
			channels,
			...(animated ? { pageHeight: height / 2 } : {}),
		},
	});
	return pipeline[format](animated ? { loop: 0, delay: [100, 200] } : {}).toBuffer();
}
module.exports = { imageBytes };
