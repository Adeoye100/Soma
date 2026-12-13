import { describe, expect, it } from 'vitest';
import {
  classifyFrameObservation,
  computeDescriptorDistance,
  estimateHeadYaw,
  verifyFaceMatch,
} from './faceVisionEngine';

function constantVector(value: number): number[] {
  return Array.from({ length: 128 }, () => value);
}

describe('FaceVisionEngine seam', () => {
  it('computes Euclidean distance and matches identical or near-identical 128-d descriptors', () => {
    const enrolled = constantVector(0.5);
    const samePerson = constantVector(0.51);
    const differentPerson = constantVector(-0.5);

    // sqrt(128 * 0.01^2) = sqrt(0.0128) ~= 0.1131
    expect(computeDescriptorDistance(enrolled, samePerson)).toBeCloseTo(0.1131, 3);

    const matchResult = verifyFaceMatch(enrolled, samePerson);
    expect(matchResult.matched).toBe(true);
    expect(matchResult.confidence).toBeGreaterThan(0.8);

    const mismatchResult = verifyFaceMatch(enrolled, differentPerson);
    expect(mismatchResult.matched).toBe(false);
    expect(mismatchResult.distance).toBeGreaterThan(1.0);
  });

  it('estimates head yaw from eye and nose coordinates to flag looking away', () => {
    // Centered nose between left eye (100) and right eye (200) -> yaw ~ 0
    const centeredYaw = estimateHeadYaw({
      leftEyeX: 100,
      rightEyeX: 200,
      noseX: 150,
    });
    expect(Math.abs(centeredYaw)).toBeLessThan(0.05);

    // Nose shifted heavily toward right eye -> looking far away
    const turnedYaw = estimateHeadYaw({
      leftEyeX: 100,
      rightEyeX: 200,
      noseX: 192,
    });
    expect(Math.abs(turnedYaw)).toBeGreaterThan(0.34);
  });

  it('classifies frame observations across no face, multiple faces, mismatch, looking away, and verified states', () => {
    const enrolled = constantVector(0.25);

    expect(
      classifyFrameObservation({ faceCount: 0, descriptor: null, headYaw: 0 }, enrolled)
    ).toMatchObject({
      status: 'warning',
      violationType: 'NO_FACE',
    });

    expect(
      classifyFrameObservation({ faceCount: 2, descriptor: constantVector(0.25), headYaw: 0 }, enrolled)
    ).toMatchObject({
      status: 'malpractice',
      violationType: 'MULTIPLE_FACES',
    });

    expect(
      classifyFrameObservation({ faceCount: 1, descriptor: constantVector(-0.8), headYaw: 0 }, enrolled)
    ).toMatchObject({
      status: 'malpractice',
      violationType: 'FACE_MISMATCH',
    });

    expect(
      classifyFrameObservation({ faceCount: 1, descriptor: constantVector(0.26), headYaw: 0.55 }, enrolled)
    ).toMatchObject({
      status: 'warning',
      violationType: 'LOOKING_AWAY',
    });

    expect(
      classifyFrameObservation({ faceCount: 1, descriptor: constantVector(0.26), headYaw: 0.04 }, enrolled)
    ).toMatchObject({
      status: 'normal',
      violationType: null,
    });
  });
});
