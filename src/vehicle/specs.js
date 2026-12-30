// Every marque, model and shape here is original fiction. Stations are
// [z (0 = nose, 1 = tail), half width, sill height, belt height, centre-line height, roof half width].
const car = def => Object.freeze({
  cda: 0.68, downforce: 0.6, redline: 7500, idle: 900, finalDrive: 3.6, brake: 1, grip: 1.05,
  springHz: 1.9, steer: 0.6, split: 0.45, lsd: 0.4, sound: { cylinders: 6, tone: 1 }, spoiler: 'none', ...def
});

export const MAKERS = Object.freeze({
  hayate: { name: 'Hayate', origin: 'Japanese' }, redford: { name: 'Redford', origin: 'American' },
  korvin: { name: 'Korvin', origin: 'Nordic rally' }, eisenhardt: { name: 'Eisenhardt', origin: 'German' },
  nordvik: { name: 'Nordvik', origin: 'Expedition' }, lumen: { name: 'Lumen', origin: 'Electric' },
  ashcombe: { name: 'Ashcombe', origin: 'British' }, valoria: { name: 'Valoria', origin: 'Italian' },
  aetherion: { name: 'Aetherion', origin: 'Atelier' }
});

export const VEHICLES = Object.freeze([
  car({ id: 'hayate-kiri', maker: 'hayate', model: 'Kiri 22R', className: 'Sports coupe', price: 24000, drive: 'rwd',
    mass: 1240, power: 228, torque: 270, redline: 7800, gears: [3.6, 2.19, 1.54, 1.21, 1, 0.83], finalDrive: 4.1, cda: 0.62,
    length: 4.25, width: 1.82, wheelbase: 2.58, track: 1.56, wheelRadius: 0.32, tyreWidth: 0.23, sound: { cylinders: 4, tone: 1.15 },
    colour: 0xd7261e, rim: 'six', headlamp: 'blade', taillamp: 'twin', grille: 'slot', spoiler: 'lip',
    stations: [[0, .66, .26, .5, .52, .45], [.07, .85, .18, .62, .64, .55], [.22, .9, .18, .74, .73, .6], [.37, .9, .18, .82, .86, .66], [.52, .9, .18, .84, 1.27, .6], [.66, .9, .18, .85, 1.25, .58], [.84, .91, .2, .9, .95, .6], [.94, .87, .24, .9, .9, .62], [1, .74, .34, .82, .83, .55]] }),
  car({ id: 'korvin-pico', maker: 'korvin', model: 'Pico RX', className: 'Rally hatch', price: 31000, drive: 'awd',
    mass: 1280, power: 270, torque: 400, redline: 7000, gears: [3.4, 2.2, 1.62, 1.26, 1.02, 0.84], finalDrive: 4.2, cda: 0.72, springHz: 1.8, grip: 1.05,
    length: 4.02, width: 1.84, wheelbase: 2.55, track: 1.57, wheelRadius: 0.325, tyreWidth: 0.235, sound: { cylinders: 4, tone: 0.9 },
    colour: 0x1456c8, rim: 'multi', headlamp: 'quad', taillamp: 'pillar', grille: 'wide', spoiler: 'roof', pods: true, offroad: 0.82,
    stations: [[0, .7, .28, .6, .62, .5], [.07, .87, .22, .72, .74, .6], [.2, .91, .22, .85, .85, .66], [.3, .9, .22, .92, .97, .7], [.45, .9, .22, .94, 1.48, .65], [.62, .9, .22, .95, 1.5, .66], [.86, .9, .23, .98, 1.44, .64], [.96, .89, .27, .98, 1.14, .66], [1, .8, .36, .9, .94, .6]] }),
  car({ id: 'redford-brawler', maker: 'redford', model: 'Brawler 427', className: 'Muscle car', price: 46000, drive: 'rwd',
    mass: 1720, power: 485, torque: 650, redline: 6600, gears: [2.66, 1.78, 1.3, 1, 0.8, 0.63], finalDrive: 3.73, cda: 0.82, grip: 0.98, springHz: 1.65,
    length: 4.9, width: 1.96, wheelbase: 2.86, track: 1.66, wheelRadius: 0.355, tyreWidth: 0.29, sound: { cylinders: 8, tone: 0.7 },
    colour: 0x1c1d20, rim: 'five', headlamp: 'round', taillamp: 'triple', grille: 'full', spoiler: 'lip', stripes: true,
    stations: [[0, .86, .3, .68, .7, .66], [.05, .97, .24, .76, .78, .72], [.2, .98, .2, .82, .86, .76], [.42, .96, .2, .86, .9, .74], [.54, .96, .2, .87, 1.31, .62], [.68, .96, .2, .89, 1.3, .6], [.8, .99, .22, .95, 1.02, .66], [.95, .97, .28, .93, .94, .72], [1, .9, .38, .86, .88, .68]] }),
  car({ id: 'eisenhardt-strom', maker: 'eisenhardt', model: 'Strom S7', className: 'Performance sedan', price: 68000, drive: 'awd', split: 0.35,
    mass: 1830, power: 510, torque: 700, redline: 7100, gears: [4.7, 3.13, 2.1, 1.67, 1.29, 1, 0.84, 0.67], finalDrive: 3.15, cda: 0.66, grip: 1.1, downforce: 0.8,
    length: 4.95, width: 1.92, wheelbase: 2.95, track: 1.64, wheelRadius: 0.355, tyreWidth: 0.275, sound: { cylinders: 8, tone: 0.95 },
    colour: 0x2d3642, rim: 'split', headlamp: 'hook', taillamp: 'bar', grille: 'shield',
    stations: [[0, .76, .27, .64, .66, .55], [.06, .91, .19, .73, .75, .62], [.2, .96, .18, .82, .83, .68], [.33, .95, .18, .9, .94, .7], [.47, .95, .18, .92, 1.42, .62], [.64, .95, .18, .93, 1.4, .6], [.79, .96, .19, .98, 1.08, .66], [.93, .93, .24, .98, 1.02, .68], [1, .82, .34, .9, .92, .62]] }),
  car({ id: 'nordvik-tundra', maker: 'nordvik', model: 'Tundra X', className: '4x4 SUV', price: 74000, drive: 'awd', split: 0.5, lsd: 0.75,
    mass: 2250, power: 420, torque: 640, redline: 6200, gears: [4.7, 3.13, 2.1, 1.67, 1.29, 1, 0.84, 0.67], finalDrive: 3.9, cda: 1.02, grip: 1.0, springHz: 1.45, offroad: 0.9,
    length: 4.85, width: 2.02, wheelbase: 2.92, track: 1.72, wheelRadius: 0.42, tyreWidth: 0.31, ride: 0.2, sound: { cylinders: 8, tone: 0.65 },
    colour: 0x55604a, rim: 'beadlock', headlamp: 'quad', taillamp: 'pillar', grille: 'shield', rack: true,
    stations: [[0, .86, .42, .88, .9, .66], [.05, .97, .36, 1.0, 1.02, .74], [.18, 1.0, .34, 1.1, 1.12, .8], [.3, .99, .34, 1.15, 1.2, .84], [.42, .99, .34, 1.17, 1.86, .76], [.65, .99, .34, 1.18, 1.9, .79], [.88, .99, .34, 1.18, 1.86, .78], [.97, .97, .4, 1.16, 1.6, .78], [1, .9, .48, 1.08, 1.14, .74]] }),
  car({ id: 'lumen-arc', maker: 'lumen', model: 'Arc E', className: 'Electric', price: 92000, drive: 'awd', split: 0.45, electric: true,
    mass: 2050, power: 670, torque: 900, redline: 17000, idle: 0, gears: [1], finalDrive: 8.6, cda: 0.52, grip: 1.12, downforce: 1,
    length: 4.72, width: 1.95, wheelbase: 2.96, track: 1.68, wheelRadius: 0.36, tyreWidth: 0.285, sound: { cylinders: 0, tone: 1 },
    colour: 0xe8ecef, rim: 'turbine', headlamp: 'bar', taillamp: 'bar', grille: 'none',
    stations: [[0, .72, .26, .5, .52, .48], [.07, .9, .18, .66, .68, .6], [.2, .97, .17, .8, .76, .68], [.3, .96, .17, .87, .9, .7], [.47, .95, .17, .9, 1.37, .6], [.62, .95, .17, .91, 1.36, .58], [.82, .97, .18, .97, 1.15, .6], [.95, .93, .24, .97, .98, .66], [1, .8, .34, .9, .92, .6]] }),
  car({ id: 'ashcombe-merrivale', maker: 'ashcombe', model: 'Merrivale GT', className: 'Grand tourer', price: 165000, drive: 'rwd',
    mass: 1770, power: 630, torque: 800, redline: 7000, gears: [4.71, 3.14, 2.11, 1.67, 1.29, 1, 0.84, 0.67], finalDrive: 3.0, cda: 0.65, grip: 1.12, downforce: 0.9,
    length: 4.78, width: 1.98, wheelbase: 2.8, track: 1.68, wheelRadius: 0.36, tyreWidth: 0.295, sound: { cylinders: 12, tone: 0.85 },
    colour: 0x0f4a36, rim: 'multi', headlamp: 'oval', taillamp: 'arc', grille: 'oval', spoiler: 'lip',
    stations: [[0, .66, .28, .54, .58, .45], [.07, .86, .2, .68, .72, .55], [.24, .97, .18, .82, .82, .62], [.45, .94, .18, .83, .88, .68], [.58, .94, .18, .85, 1.28, .57], [.7, .96, .18, .87, 1.24, .54], [.83, 1.0, .2, .95, 1.0, .58], [.95, .93, .26, .9, .9, .6], [1, .76, .38, .8, .82, .5]] }),
  car({ id: 'valoria-fulmine', maker: 'valoria', model: 'Fulmine V10', className: 'Mid-engine supercar', price: 285000, drive: 'rwd', lsd: 0.55,
    mass: 1490, power: 660, torque: 600, redline: 8700, gears: [3.13, 2.19, 1.69, 1.35, 1.12, 0.93, 0.79], finalDrive: 4.1, cda: 0.7, grip: 1.2, downforce: 1.6, springHz: 2.3,
    length: 4.55, width: 2.0, wheelbase: 2.66, track: 1.7, wheelRadius: 0.345, tyreWidth: 0.31, sound: { cylinders: 10, tone: 1.1 },
    colour: 0xf2b705, rim: 'split', headlamp: 'slash', taillamp: 'hex', grille: 'twin', spoiler: 'lip', intakes: true,
    stations: [[0, .7, .2, .38, .4, .45], [.09, .94, .14, .57, .5, .56], [.22, .99, .14, .72, .63, .6], [.34, .93, .14, .72, .75, .66], [.49, .94, .14, .74, 1.14, .55], [.6, .97, .14, .8, 1.13, .52], [.76, 1.01, .15, .9, .92, .52], [.93, .98, .22, .88, .84, .62], [1, .86, .34, .78, .78, .6]] }),
  car({ id: 'aetherion-v12-rs', maker: 'aetherion', model: 'V12-RS', className: 'Track hypercar', price: 920000, drive: 'rwd', lsd: 0.6,
    mass: 1380, power: 920, torque: 830, redline: 9200, gears: [2.92, 2.05, 1.58, 1.27, 1.03, 0.86, 0.72], finalDrive: 3.9, cda: 0.76, grip: 1.35, downforce: 3.2, springHz: 2.7, brake: 1.25,
    length: 4.72, width: 2.04, wheelbase: 2.74, track: 1.72, wheelRadius: 0.355, tyreWidth: 0.34, sound: { cylinders: 12, tone: 1.25 },
    colour: 0x9fb4c9, rim: 'five', headlamp: 'slash', taillamp: 'arc', grille: 'twin', spoiler: 'wing', intakes: true,
    stations: [[0, .82, .18, .34, .32, .4], [.09, 1.0, .12, .6, .44, .46], [.22, 1.02, .12, .7, .57, .5], [.34, .88, .12, .66, .72, .56], [.47, .9, .12, .7, 1.08, .42], [.58, .93, .12, .74, 1.09, .38], [.76, 1.03, .13, .9, .86, .34], [.93, 1.0, .2, .86, .72, .5], [1, .92, .32, .74, .66, .55]] })
]);

export const getVehicle = id => {
  const v = VEHICLES.find(s => s.id === id);
  if (!v) throw new Error(`Unknown vehicle: ${id}`);
  return v;
};

export const fullName = v => `${MAKERS[v.maker].name} ${v.model}`;

export const UPGRADES = Object.freeze({
  engine: { label: 'Engine', cost: 0.09, note: '+8% power and torque per level' },
  tyres: { label: 'Tyres', cost: 0.05, note: '+5% grip per level' },
  brakes: { label: 'Brakes', cost: 0.04, note: '+10% braking per level' },
  weight: { label: 'Weight reduction', cost: 0.07, note: '-4% mass per level' },
  gearbox: { label: 'Gearbox', cost: 0.04, note: 'Faster shifts per level' }
});
export const MAX_LEVEL = 3;

export const defaultSetup = v => ({
  colour: v.colour, finish: 'metallic', rim: v.rim, rimColour: 0x9aa4ad, spoiler: v.spoiler, ride: 0,
  upgrades: { engine: 0, tyres: 0, brakes: 0, weight: 0, gearbox: 0 },
  tune: { finalDrive: 1, stiffness: 1, brakeBias: 0.62, downforce: 1, diff: v.lsd }
});

// Stock specification plus the owner's upgrades and tuning.
export function effectiveSpec(v, setup = defaultSetup(v)) {
  const u = setup.upgrades, t = setup.tune;
  return {
    ...v,
    power: v.power * (1 + 0.08 * u.engine), torque: v.torque * (1 + 0.08 * u.engine),
    grip: v.grip * (1 + 0.05 * u.tyres), brake: v.brake * (1 + 0.1 * u.brakes),
    mass: v.mass * (1 - 0.04 * u.weight), shiftTime: 0.2 - 0.045 * u.gearbox,
    finalDrive: v.finalDrive * t.finalDrive, springHz: v.springHz * t.stiffness, brakeBias: t.brakeBias,
    downforce: v.downforce * t.downforce, lsd: t.diff, ride: (v.ride ?? 0) + setup.ride
  };
}

export function performanceIndex(s) {
  const pw = s.power / s.mass;
  return Math.round(Math.min(999, 180 + pw * 850 + (s.grip - 1) * 500 + (s.brake - 1) * 80 + s.downforce * 30 + (s.drive === 'awd' ? 25 : 0)));
}
