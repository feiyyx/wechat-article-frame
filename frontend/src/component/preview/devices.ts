export interface PreviewDevice {
	id: string;
	name: string;
	width: number;
	height: number;
	camera: 'notch' | 'island' | 'punch';
}

// Logical portrait screen sizes, not physical pixels or Safari's reduced browser viewport.
// Source: microsoft/playwright packages/isomorphic/deviceDescriptorsSource.json (2026-10-09).
export const defaultPreviewDevice: PreviewDevice = {
	id: 'iphone-14',
	name: 'iPhone 14',
	width: 390,
	height: 844,
	camera: 'notch',
};
export const previewDevices: readonly PreviewDevice[] = [
	defaultPreviewDevice,
	{
		id: 'iphone-14-pro',
		name: 'iPhone 14 Pro',
		width: 393,
		height: 852,
		camera: 'island',
	},
	{
		id: 'iphone-14-pro-max',
		name: 'iPhone 14 Pro Max',
		width: 430,
		height: 932,
		camera: 'island',
	},
	{
		id: 'iphone-16-pro',
		name: 'iPhone 16 Pro',
		width: 402,
		height: 874,
		camera: 'island',
	},
	{
		id: 'iphone-16-pro-max',
		name: 'iPhone 16 Pro Max',
		width: 440,
		height: 956,
		camera: 'island',
	},
	{
		id: 'galaxy-s24',
		name: 'Galaxy S24',
		width: 360,
		height: 780,
		camera: 'punch',
	},
	{
		id: 'pixel-7',
		name: 'Pixel 7',
		width: 412,
		height: 915,
		camera: 'punch',
	},
];

export function getPreviewDevice(id: string): PreviewDevice {
	return (
		previewDevices.find((device) => {
			return device.id === id;
		}) ?? defaultPreviewDevice
	);
}
