export type TierId = 'free' | 'solla' | 'metro' | 'astro';
export type PaidTierId = 'solla' | 'metro' | 'astro';

export interface TierDefinition {
  id: TierId;
  rank: number;
  name: string;
  codename: string;
  tagline: string;
  bonusExams: number;
  priceNgn: number;
  priceKobo: number;
  priceUsdCents: number;
  maxFileSizeMb: number;
  maxMaterials: number;
  maxOcrPages: number;
  privateExamsEnabled: boolean;
  spacedDrillEnabled: boolean;
  autoFlashcardsEnabled: boolean;
  credibilityExportEnabled: boolean;
  priorityAiRouting: boolean;
  perks: string[];
}

export const TIER_DEFINITIONS: Record<TierId, TierDefinition> = {
  free: {
    id: 'free',
    rank: 1,
    name: 'Free',
    codename: 'Starter',
    tagline: '3 starter AI exams + unlimited Community Marketplace practice',
    bonusExams: 0,
    priceNgn: 0,
    priceKobo: 0,
    priceUsdCents: 0,
    maxFileSizeMb: 50,
    maxMaterials: 3,
    maxOcrPages: 10,
    privateExamsEnabled: false,
    spacedDrillEnabled: false,
    autoFlashcardsEnabled: false,
    credibilityExportEnabled: false,
    priorityAiRouting: false,
    perks: [
      '3 lifetime free starter AI exams',
      'Unlimited zero-AI Community Exam Marketplace practice',
      'Up to 50 MB file upload (3 docs per exam)',
      'Browser-first IndexedDB vault + compressed text sync',
    ],
  },
  solla: {
    id: 'solla',
    rank: 2,
    name: 'Plus',
    codename: 'Solla',
    tagline: '+3 battery-life exams and 150 MB browser-first uploads',
    bonusExams: 3,
    priceNgn: 500,
    priceKobo: 50_000,
    priceUsdCents: 100,
    maxFileSizeMb: 150,
    maxMaterials: 6,
    maxOcrPages: 20,
    privateExamsEnabled: false,
    spacedDrillEnabled: true,
    autoFlashcardsEnabled: true,
    credibilityExportEnabled: false,
    priorityAiRouting: true,
    perks: [
      '+3 battery-life AI exam renewals (rolls over until used)',
      'Up to 150 MB file uploads & 6 documents per exam',
      'Up to 20 OCR pages per scanned PDF',
      'Missed-Question Spaced Drill & Auto Flashcards (0 AI cost)',
      'Auto-returns cleanly to Free once battery reaches 0',
    ],
  },
  metro: {
    id: 'metro',
    rank: 3,
    name: 'Pro',
    codename: 'Metro',
    tagline: '+6 battery-life exams, 250 MB uploads & Private Exam Sessions',
    bonusExams: 6,
    priceNgn: 1_000,
    priceKobo: 100_000,
    priceUsdCents: 200,
    maxFileSizeMb: 250,
    maxMaterials: 10,
    maxOcrPages: 35,
    privateExamsEnabled: true,
    spacedDrillEnabled: true,
    autoFlashcardsEnabled: true,
    credibilityExportEnabled: true,
    priorityAiRouting: true,
    perks: [
      '+6 battery-life AI exam renewals (rolls over until used)',
      'Private Examination Sessions unlocked (opt out of Marketplace)',
      'Up to 250 MB file uploads & 10 documents per exam',
      'Up to 35 OCR pages per scanned PDF + Proctored Credibility Export',
      'Auto-returns cleanly to Free once battery reaches 0',
    ],
  },
  astro: {
    id: 'astro',
    rank: 4,
    name: 'Max',
    codename: 'Astro',
    tagline: '+9 battery-life exams, 300 MB uploads & 15-doc synthesis',
    bonusExams: 9,
    priceNgn: 1_500,
    priceKobo: 150_000,
    priceUsdCents: 300,
    maxFileSizeMb: 300,
    maxMaterials: 15,
    maxOcrPages: 50,
    privateExamsEnabled: true,
    spacedDrillEnabled: true,
    autoFlashcardsEnabled: true,
    credibilityExportEnabled: true,
    priorityAiRouting: true,
    perks: [
      '+9 battery-life AI exam renewals (rolls over until used)',
      'Up to 300 MB file uploads & up to 15 documents per exam',
      'Private Examination Sessions (default-on option)',
      'Up to 50 OCR pages per scanned PDF + top-priority AI routing',
      'Auto-returns cleanly to Free once battery reaches 0',
    ],
  },
};

export function isPaidTierId(value: unknown): value is PaidTierId {
  return value === 'solla' || value === 'metro' || value === 'astro';
}

export function getTierDefinition(tierId?: string | null): TierDefinition {
  if (tierId === 'solla' || tierId === 'metro' || tierId === 'astro') {
    return TIER_DEFINITIONS[tierId];
  }
  return TIER_DEFINITIONS.free;
}
