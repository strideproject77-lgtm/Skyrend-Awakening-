import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { readFileSync } from 'node:fs';
import { Vehicle, SURFACE } from '../src/vehicle/physics.js';
import { applySetupToSpec } from '../src/game/tuning.js';

await RAPIER.init().catch(() => {});
