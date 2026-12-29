export default Object.freeze({
  id: 'aetherion-v12-rs', displayName: 'Aetherion V12-RS', category: 'hypercar', drivetrain: 'rwd', transmission: '7-speed-dct', engine: '6.5L naturally aspirated V12',
  physics: {
    mass: 1540, length: 4.72, width: 2.04, wheelbase: 2.72, trackWidth: 1.72, wheelRadius: 0.355, tireWidth: 0.315,
    chassisHeight: 0.34, chassisCenterY: -0.12, cabinHeight: 0.82, cabinLength: 1.36, cabinCenterY: 0.42, cabinCenterZ: -0.04,
    wheelMountY: -0.08, spawnHeight: 0.55, visualRideHeightOffset: 0.49, linearDamping: 0.012, angularDamping: 0.34,
    frontSuspensionStiffness: 52, rearSuspensionStiffness: 58, frontRestLength: 0.29, rearRestLength: 0.30,
    frontGrip: 4.35, rearGrip: 4.55, dampingRelaxation: 2.55, dampingCompression: 4.9, maxSuspensionForce: 18000,
    maxSuspensionTravel: 0.22, frontRollInfluence: 0.075, rearRollInfluence: 0.065, maxSteeringAngle: 0.48, steeringFadeSpeed: 245
  },
  powertrain: {
    idleRpm: 950, maxRpm: 8700, finalDrive: 3.42, efficiency: 0.88,
    gearRatios: [2.92,2.05,1.58,1.27,1.03,0.86,0.72],
    torqueCurve: [[950,390],[1800,475],[2800,555],[4000,625],[5200,675],[6500,710],[7600,690],[8700,620]],
    shiftInterruption: 0.085, maxWheelForce: 10500, maxBrakeForce: 7200, frontBrakeBias: 0.64, handbrakeForce: 4200
  },
  visual: { bodyColor: 0xb9c6d4, glassColor: 0x101a27, carbonColor: 0x11161c, wheelColor: 0x9da9b6 }
});
