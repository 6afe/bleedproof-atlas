export interface AtlasFrame {
  name: string; x: number; y: number; w: number; h: number;
  rotated: boolean; trimmed: boolean;
  sourceSize: { w: number; h: number } | null;
  spriteSourceSize: { x: number; y: number; w: number; h: number } | null;
}
export interface Atlas { width: number; height: number; image: string | null; frames: AtlasFrame[]; format: string | null }
export interface AtlasIssue { code: string; severity: 'error' | 'warning' | 'info'; message: string; frame: string | null }
export interface AtlasReport {
  width: number; height: number; image: string | null; frameCount: number;
  powerOfTwo: boolean; occupancy: number; minGap: number | null;
  requiredPadding: number; mipLevels: number;
  halfTexelInset: { u: number | null; v: number | null };
  issues: AtlasIssue[]; errors: number; warnings: number; infos: number;
  score: number; pass: boolean;
}
export interface ValidateOptions {
  profile?: 'webgl1' | 'mobile' | 'desktop' | 'webgl2';
  mipLevels?: number; minPadding?: number; maxSize?: number;
  requirePot?: boolean; blockSize?: number; minOccupancy?: number;
  allowRotation?: boolean; strict?: boolean; maxPairIssues?: number;
  imageSize?: { width: number; height: number };
}
export const PROFILES: Record<string, { maxSize: number; pot: string; note: string }>;
export function isPowerOfTwo(n: number): boolean;
export function nextPowerOfTwo(n: number): number;
export function paddingForMipLevels(mipLevels: number): number;
export function parseAtlas(data: unknown): Atlas;
export function validateAtlas(data: unknown, options?: ValidateOptions): AtlasReport;
export function gate(report: AtlasReport, options?: { strict?: boolean; minScore?: number }): { pass: boolean; failures: string[] };
export function formatReport(report: AtlasReport, options?: { format?: 'text' | 'json' }): string;
export function formatMarkdown(report: AtlasReport): string;
