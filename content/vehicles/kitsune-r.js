export default Object.freeze({
  id: 'kitsune-r', displayName: 'Kitsune R', category: 'sports', drivetrain: 'rwd', transmission: 'manual',
  mass: 1320, dimensions: { width: 1.9, height: 1.35, length: 4.15 }, wheelRadius: 0.355, finalDrive: 3.9,
  gearRatios: [3.1, 2.13, 1.48, 1.15, 0.92, 0.76], reverseRatio: 2.9, maxRpm: 7200,
  torqueCurve: [[900,145],[1800,205],[3000,255],[4400,282],[5600,275],[6800,245],[7200,210]],
  handling: { steeringLimit: 0.52, steeringFadeSpeed: 220, suspensionStiffness: 34, tireGrip: 4.8 },
  visual: { bodyColor: 0xb82431, glassColor: 0x152a38 }
});
