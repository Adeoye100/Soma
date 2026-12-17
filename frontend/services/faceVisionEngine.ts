export type FrameViolationType =
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'FACE_MISMATCH'
  | 'LOOKING_AWAY';

export interface FrameObservation {
  faceCount: number;
  descriptor: number[] | null;
  headYaw: number;
  headPitch?: number;
}

export interface FaceMatchResult {
  matched: boolean;
  distance: number;
  confidence: number;
}

export interface FrameClassification {
  status: 'normal' | 'warning' | 'malpractice';
  violationType: FrameViolationType | null;
  reason: string;
  distance?: number;
}

export interface FaceVisionEngine {
  loadModels(): Promise<void>;
  analyzeFrame(source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement): Promise<FrameObservation>;
}

export const FACE_MODELS_BASE_URL = '/models';
export const DEFAULT_FACE_MATCH_THRESHOLD = 0.58;
export const LOOKING_AWAY_YAW_THRESHOLD = 0.34;
export const LOOKING_AWAY_PITCH_THRESHOLD = 0.36;

export function computeDescriptorDistance(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) {
    return Number.POSITIVE_INFINITY;
  }
  let sumSq = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = a[i] - b[i];
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq);
}

export function verifyFaceMatch(
  enrolledDescriptor: readonly number[],
  liveDescriptor: readonly number[],
  threshold: number = DEFAULT_FACE_MATCH_THRESHOLD
): FaceMatchResult {
  const distance = computeDescriptorDistance(enrolledDescriptor, liveDescriptor);
  if (!Number.isFinite(distance)) {
    return { matched: false, distance, confidence: 0 };
  }
  const matched = distance <= threshold;
  const confidence = Math.max(0, Math.min(1, Number((1 - distance / 1.2).toFixed(3))));
  return { matched, distance, confidence };
}

export function estimateHeadYaw(coords: {
  leftEyeX: number;
  rightEyeX: number;
  noseX: number;
}): number {
  const eyeSpan = Math.abs(coords.rightEyeX - coords.leftEyeX);
  if (eyeSpan < 1) return 0;
  const midEyeX = (coords.leftEyeX + coords.rightEyeX) / 2;
  const offset = (coords.noseX - midEyeX) / (eyeSpan / 2);
  return Math.max(-1, Math.min(1, Number(offset.toFixed(3))));
}

export function estimateHeadPitch(coords: {
  eyesMidY: number;
  noseY: number;
  jawBottomY: number;
}): number {
  const faceHeight = Math.abs(coords.jawBottomY - coords.eyesMidY);
  if (faceHeight < 1) return 0;
  // Neutral nose-to-eyes ratio is ~0.38 of eye-to-chin height; deviations indicate looking up or down
  const ratio = (coords.noseY - coords.eyesMidY) / faceHeight;
  const normalized = (ratio - 0.38) / 0.38;
  return Math.max(-1, Math.min(1, Number(normalized.toFixed(3))));
}

export function classifyFrameObservation(
  observation: FrameObservation,
  enrolledDescriptor: readonly number[] | null,
  threshold: number = DEFAULT_FACE_MATCH_THRESHOLD
): FrameClassification {
  if (observation.faceCount <= 0) {
    return {
      status: 'warning',
      violationType: 'NO_FACE',
      reason: 'No face detected in camera frame',
    };
  }

  if (observation.faceCount > 1) {
    return {
      status: 'malpractice',
      violationType: 'MULTIPLE_FACES',
      reason: `${observation.faceCount} faces detected in camera frame`,
    };
  }

  if (enrolledDescriptor && enrolledDescriptor.length === 128 && observation.descriptor) {
    const match = verifyFaceMatch(enrolledDescriptor, observation.descriptor, threshold);
    if (!match.matched) {
      return {
        status: 'malpractice',
        violationType: 'FACE_MISMATCH',
        reason: 'Live face does not match enrolled profile',
        distance: match.distance,
      };
    }
  }

  if (Math.abs(observation.headYaw) > LOOKING_AWAY_YAW_THRESHOLD) {
    return {
      status: 'warning',
      violationType: 'LOOKING_AWAY',
      reason: 'Gaze or head turned horizontally away from screen',
    };
  }

  if (
    typeof observation.headPitch === 'number' &&
    Math.abs(observation.headPitch) > LOOKING_AWAY_PITCH_THRESHOLD
  ) {
    return {
      status: 'warning',
      violationType: 'LOOKING_AWAY',
      reason:
        observation.headPitch > 0
          ? 'Gaze directed downward away from exam screen'
          : 'Gaze directed upward away from exam screen',
    };
  }

  return {
    status: 'normal',
    violationType: null,
    reason: 'Face verified and focused',
  };
}

let cachedFaceApiModule: typeof import('@vladmandic/face-api') | null = null;
let modelsLoadedPromise: Promise<void> | null = null;

async function getFaceApi() {
  if (!cachedFaceApiModule) {
    cachedFaceApiModule = await import('@vladmandic/face-api');
  }
  return cachedFaceApiModule;
}

/**
 * Lazy-loading browser FaceVisionEngine powered by @vladmandic/face-api.
 * Models stay unloaded until the user turns Proctored Mode on.
 */
export function createBrowserFaceVisionEngine(): FaceVisionEngine {
  return {
    async loadModels(): Promise<void> {
      if (!modelsLoadedPromise) {
        modelsLoadedPromise = (async () => {
          const faceapi = await getFaceApi();
          await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODELS_BASE_URL),
            faceapi.nets.faceLandmark68TinyNet.loadFromUri(FACE_MODELS_BASE_URL),
            faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODELS_BASE_URL),
          ]);
        })().catch((err) => {
          modelsLoadedPromise = null;
          throw err;
        });
      }
      return modelsLoadedPromise;
    },

    async analyzeFrame(
      source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
    ): Promise<FrameObservation> {
      await this.loadModels();
      const faceapi = await getFaceApi();
      const options = new faceapi.TinyFaceDetectorOptions({
        inputSize: 224,
        scoreThreshold: 0.45,
      });

      const detections = await faceapi
        .detectAllFaces(source, options)
        .withFaceLandmarks(true)
        .withFaceDescriptors();

      if (!detections || detections.length === 0) {
        return { faceCount: 0, descriptor: null, headYaw: 0 };
      }

      const primary = detections[0];
      const leftEyePts = primary.landmarks.getLeftEye();
      const rightEyePts = primary.landmarks.getRightEye();
      const nosePts = primary.landmarks.getNose();
      const jawPts = primary.landmarks.getJawOutline();

      const avgX = (pts: Array<{ x: number }>) =>
        pts.length > 0 ? pts.reduce((sum, p) => sum + p.x, 0) / pts.length : 0;
      const avgY = (pts: Array<{ y: number }>) =>
        pts.length > 0 ? pts.reduce((sum, p) => sum + p.y, 0) / pts.length : 0;
      const noseTip = nosePts[Math.floor(nosePts.length / 2)] || nosePts[0] || { x: 0, y: 0 };
      const jawBottom = jawPts[Math.floor(jawPts.length / 2)] || jawPts[0] || { y: 0 };

      const headYaw = estimateHeadYaw({
        leftEyeX: avgX(leftEyePts),
        rightEyeX: avgX(rightEyePts),
        noseX: noseTip.x,
      });

      const headPitch = estimateHeadPitch({
        eyesMidY: (avgY(leftEyePts) + avgY(rightEyePts)) / 2,
        noseY: noseTip.y,
        jawBottomY: jawBottom.y,
      });

      return {
        faceCount: detections.length,
        descriptor: primary.descriptor ? Array.from(primary.descriptor) : null,
        headYaw,
        headPitch,
      };
    },
  };
}
