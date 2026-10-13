import { z } from 'zod';
import { imageLimits } from './image-policy';
export {
	imageLimits,
	imageUrl,
	imageIdFromUrl,
	imageReferenceError,
} from './image-policy';

export const imageIdSchema = z.uuid().transform((id) => {
	return id.toLowerCase();
});
const extensions = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'image/gif': 'gif',
};
export const imageResourceSchema = z
	.object({
		formatVersion: z.literal(1),
		type: z.literal('image'),
		id: imageIdSchema,
		path: z.string(),
		mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
		size: z.number().int().positive().max(imageLimits.outputBytes),
		width: z.number().int().positive().max(imageLimits.dimension),
		height: z.number().int().positive().max(imageLimits.dimension),
		frames: z.number().int().positive().max(imageLimits.frames),
		createdAt: z.iso.datetime(),
	})
	.strict()
	.refine((resource) => {
		return (
			resource.path === `images/${resource.id}.${extensions[resource.mime]}` &&
			resource.width * resource.height * resource.frames <= imageLimits.pixels
		);
	}, '图片路径或总像素数不正确。');
export type ImageResource = z.infer<typeof imageResourceSchema>;
export const imageResourcesSchema = z
	.array(imageResourceSchema)
	.max(200)
	.refine((resources) => {
		return (
			new Set(
				resources.map((resource) => {
					return resource.id;
				}),
			).size === resources.length
		);
	}, '图片清单包含重复 ID。');
