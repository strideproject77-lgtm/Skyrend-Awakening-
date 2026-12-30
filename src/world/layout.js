// Hand-authored geography of the Shinkai peninsula. Units are metres, -Z is north, the sea is west.
export const HALF = 2048;
export const CELL = 4;
export const SEA_LEVEL = 0;

export const DISTRICTS = Object.freeze([
  { id: 'city', name: 'Kaigan City', x: 180, z: 260, radius: 430 },
  { id: 'village', name: 'Mizuho Village', x: -760, z: -200, radius: 190 },
  { id: 'forest', name: 'Kurogane Forest', x: 1150, z: -150, radius: 520 },
  { id: 'mountains', name: 'Raiden Mountains', x: 150, z: -1350, radius: 600 },
  { id: 'dunes', name: 'Akasuna Off-road Park', x: 1100, z: 1180, radius: 450 },
  { id: 'coast', name: 'Shiosai Coast', x: -1220, z: 300, radius: 420 }
]);

export const LANDMARKS = Object.freeze([
  { id: 'lighthouse', name: 'Cape Lighthouse', x: -1420, z: 1180 },
  { id: 'summit', name: 'Raiden Summit', x: 330, z: -1560 },
  { id: 'windfarm', name: 'Ridge Wind Farm', x: 1420, z: -900 },
  { id: 'bridge', name: 'Hayase Bridge', x: -1150, z: 760 },
  { id: 'plaza', name: 'City Plaza', x: 180, z: 260 },
  { id: 'village', name: 'Mizuho Square', x: -760, z: -200 },
  { id: 'arena', name: 'Akasuna Camp', x: 1100, z: 1180 }
]);

export const RIVER = [[520, -900], [260, -420], [-280, 420], [-620, 700], [-1150, 760], [-1600, 780]];

const grid = [];
for (const x of [-100, 40, 180, 320, 460]) grid.push({ id: `ave-${x}`, type: 'street', width: 12, points: [[x, -20], [x, 260], [x, 540]] });
for (const z of [-20, 120, 260, 400, 540]) grid.push({ id: `st-${z}`, type: 'street', width: 12, points: [[-100, z], [180, z], [460, z]] });

export const ROADS = Object.freeze([
  { id: 'coast-highway', type: 'highway', width: 18, points: [[-1100, -1050], [-1170, -700], [-1190, -250], [-1140, 180], [-1170, 520], [-1150, 760], [-1140, 1000], [-1230, 1250], [-1080, 1520]] },
  { id: 'ring', type: 'highway', width: 16, closed: true, points: [[-1140, 180], [-760, -200], [-420, -640], [150, -760], [760, -620], [1180, -250], [1220, 350], [900, 800], [500, 980], [-100, 1050], [-700, 1180], [-1080, 1520], [-1230, 1250], [-1140, 1000], [-1150, 760], [-1170, 520]] },
  { id: 'mountain-pass', type: 'road', width: 11, points: [[150, -760], [-60, -940], [180, -1080], [-120, -1240], [-20, -1420], [330, -1560], [620, -1420], [500, -1240], [760, -1120], [640, -900], [760, -620]] },
  { id: 'city-north', type: 'road', width: 12, points: [[180, -20], [130, -360], [150, -760]] },
  { id: 'city-east', type: 'road', width: 12, points: [[460, 260], [820, 260], [1220, 350]] },
  { id: 'city-south', type: 'road', width: 12, points: [[180, 540], [260, 780], [500, 980]] },
  { id: 'city-west', type: 'road', width: 12, points: [[-100, 120], [-430, -40], [-760, -200]] },
  { id: 'ridge-road', type: 'road', width: 10, points: [[1180, -250], [1400, -560], [1430, -900]] },
  { id: 'dune-trail', type: 'dirt', width: 9, closed: true, points: [[900, 800], [1180, 920], [1500, 1050], [1420, 1350], [1080, 1420], [760, 1300], [880, 1080]] },
  { id: 'forest-trail', type: 'dirt', width: 8, points: [[1220, 350], [1560, 140], [1620, -240], [1380, -430], [1180, -250]] },
  ...grid
]);
