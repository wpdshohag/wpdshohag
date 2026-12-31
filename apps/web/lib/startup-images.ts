/** The colour behind the mark in the opening pictures. The mark has orange in it, so it stands on white. */
export const startColor = "#ffffff";

/** Width, height and pixel density of the iPhones that can hold the app. An iPhone takes only a picture of its exact size. */
export const iphones = [
  [320, 568, 2], [375, 667, 2], [414, 736, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3], [390, 844, 3], [428, 926, 3],
  [393, 852, 3], [430, 932, 3], [402, 874, 3], [440, 956, 3], [420, 912, 3],
] as const;

/** The pictures are in public/start. Draw them again with scripts/draw-start.mjs after a change to the logo, the colour or this list. */
export const startupImages = iphones.map(([width, height, density]) => ({
  url: `/app/start/${width * density}x${height * density}.png`,
  media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${density}) and (orientation: portrait)`,
}));
