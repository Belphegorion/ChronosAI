import { Cohort, Course, Educator, Venue } from '../../models/index.js';
import { TenantContext } from '../../tenancy/tenantContext.js';
import type {
  MappedSlotDraft,
  MergeProposal,
  ReconciliationResult,
  TimeConfigProposal,
} from './types.js';

export function normalizeEntityLabel(raw: string, stripHonorifics = false): string {
  let clean = raw.trim().toLowerCase();
  if (stripHonorifics) {
    clean = clean.replace(/\b(dr|prof|mr|mrs|ms|er|shri|smt)\.?\s+/gi, '');
  }
  return clean
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function jaroWinklerSimilarity(aRaw: string, bRaw: string): number {
  const a = aRaw.toLowerCase();
  const b = bRaw.toLowerCase();
  if (a === b) return 1.0;
  if (!a || !b) return 0.0;

  const matchDist = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatched = new Array(a.length).fill(false);
  const bMatched = new Array(b.length).fill(false);

  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatched[j] || a[i] !== b[j]) continue;
      aMatched[i] = true;
      bMatched[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0.0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatched[i]) continue;
    while (!bMatched[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }

  const jaro =
    (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;

  let prefix = 0;
  for (let i = 0; i < Math.min(4, a.length, b.length); i++) {
    if (a[i] === b[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

function tokenJaccardOrAbbrevMatch(aNorm: string, bNorm: string): number {
  const ta = aNorm.split(' ').filter(Boolean);
  const tb = bNorm.split(' ').filter(Boolean);
  if (ta.length === 0 || tb.length === 0) return 0;

  // Token-order-invariant exact match ("kumar a" vs "a kumar")
  const sortedA = [...ta].sort().join(' ');
  const sortedB = [...tb].sort().join(' ');
  if (sortedA === sortedB) return 0.98;

  // Check surname + first-initial match ("a kumar" vs "arun kumar")
  const [shorter, longer] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (shorter.length >= 2 && longer.length >= 2) {
    const lastMatch =
      shorter[shorter.length - 1] === longer[longer.length - 1] ||
      shorter[0] === longer[longer.length - 1];
    if (lastMatch) {
      const otherS = shorter.filter((t) => t !== longer[longer.length - 1]);
      const otherL = longer.filter((t) => t !== longer[longer.length - 1]);
      if (
        otherS.length > 0 &&
        otherL.length > 0 &&
        (otherS[0][0] === otherL[0][0] || otherS[0] === otherL[0])
      ) {
        return 0.91;
      }
    }
  }

  const setA = new Set(ta);
  const setB = new Set(tb);
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter++;
  const union = new Set([...ta, ...tb]).size;
  const jaccard = union > 0 ? inter / union : 0;
  return Math.max(jaccard, jaroWinklerSimilarity(aNorm, bNorm));
}

function extractNumbers(s: string): string {
  return (s.match(/\d+/g) || []).join(',');
}

function scoreNonEducatorVariant(
  entityType: MergeProposal['entityType'],
  aNorm: string,
  bNorm: string
): number {
  if (aNorm === bNorm) return 1.0;
  const aCompact = aNorm.replace(/\s+/g, '');
  const bCompact = bNorm.replace(/\s+/g, '');
  if (aCompact === bCompact) return 0.98;

  // Never merge distinct numbered rooms/courses/cohorts (e.g. LH-101 vs LH-102, CS301 vs CS302)
  const numsA = extractNumbers(aNorm);
  const numsB = extractNumbers(bNorm);
  if (numsA && numsB && numsA !== numsB) {
    return 0.0;
  }

  // Never merge distinct cohort sections with same year/sem (e.g. CSE-3A vs CSE-3B, CS 3 A vs CS 3 B)
  if (entityType === 'cohort') {
    const tailA = aCompact.match(/(\d+[a-z]{1,2}|[a-z])$/i)?.[1];
    const tailB = bCompact.match(/(\d+[a-z]{1,2}|[a-z])$/i)?.[1];
    if (tailA && tailB && tailA !== tailB) {
      return 0.0;
    }
  }

  return jaroWinklerSimilarity(aNorm, bNorm);
}

function clusterVariants(
  entityType: MergeProposal['entityType'],
  rawValues: string[],
  dbDocs: Array<{ _id: any; code?: string; name?: string; employeeCode?: string }>,
  stripHonorifics: boolean
): MergeProposal[] {
  const uniqueRaw = Array.from(new Set(rawValues.map((v) => v.trim()).filter(Boolean)));
  const clusters: Array<{ variants: string[]; norms: string[] }> = [];

  for (const raw of uniqueRaw) {
    const norm = normalizeEntityLabel(raw, stripHonorifics);
    if (!norm) continue;

    let bestCluster: (typeof clusters)[0] | null = null;
    let bestScore = 0;

    for (const cl of clusters) {
      for (const existingNorm of cl.norms) {
        const score = stripHonorifics
          ? tokenJaccardOrAbbrevMatch(norm, existingNorm)
          : scoreNonEducatorVariant(entityType, norm, existingNorm);
        if (score >= 0.86 && score > bestScore) {
          bestScore = score;
          bestCluster = cl;
        }
      }
    }

    if (bestCluster) {
      bestCluster.variants.push(raw);
      bestCluster.norms.push(norm);
    } else {
      clusters.push({ variants: [raw], norms: [norm] });
    }
  }

  return clusters.map((cl, idx) => {
    // Pick longest / richest variant as default canonical suggestion
    const canonicalName = [...cl.variants].sort((a, b) => b.length - a.length)[0];
    const canonNorm = normalizeEntityLabel(canonicalName, stripHonorifics);

    // Match against existing DB docs
    let matchedDoc: (typeof dbDocs)[0] | undefined;
    let bestDbScore = 0;

    for (const doc of dbDocs) {
      const codeStr = (doc.code || doc.employeeCode || '').trim();
      const nameStr = (doc.name || '').trim();
      const codeNorm = normalizeEntityLabel(codeStr, false);
      const nameNorm = normalizeEntityLabel(nameStr, stripHonorifics);

      if (codeNorm && cl.norms.some((n) => n === codeNorm)) {
        matchedDoc = doc;
        bestDbScore = 1.0;
        break;
      }
      if (nameNorm) {
        const s = stripHonorifics
          ? tokenJaccardOrAbbrevMatch(canonNorm, nameNorm)
          : scoreNonEducatorVariant(entityType, canonNorm, nameNorm);
        if (s >= 0.86 && s > bestDbScore) {
          bestDbScore = s;
          matchedDoc = doc;
        }
      }
    }

    const hasMultipleVariants = cl.variants.length > 1;
    return {
      entityType,
      groupKey: `${entityType}:${idx}:${canonNorm.replace(/\s+/g, '_')}`,
      canonicalName: matchedDoc?.name || canonicalName,
      variants: cl.variants,
      matchedDbId: matchedDoc?._id?.toString(),
      matchedDbCode: matchedDoc?.code || matchedDoc?.employeeCode,
      matchedDbLabel: matchedDoc ? `${matchedDoc.name || ''} (${matchedDoc.code || matchedDoc.employeeCode || ''})`.trim() : undefined,
      confidence: bestDbScore > 0 ? Math.round(bestDbScore * 100) / 100 : hasMultipleVariants ? 0.88 : 1.0,
      // Single exact value requires no manual merge confirmation; multiple variants ALWAYS require user confirmation!
      confirmed: !hasMultipleVariants,
    };
  });
}

export async function reconcileImportEntities(
  institutionId: string,
  mappedSlots: MappedSlotDraft[],
  proposedTimeConfig: TimeConfigProposal,
  decisions?: Array<{ groupKey: string; canonicalName?: string; confirmed: boolean; matchedDbId?: string }>
): Promise<{ reconciliation: ReconciliationResult; updatedSlots: MappedSlotDraft[] }> {
  return TenantContext.run(institutionId, async () => {
    const [cohorts, educators, courses, venues] = await Promise.all([
      Cohort.find({}).select('code name').lean(),
      Educator.find({}).select('employeeCode name').lean(),
      Course.find({}).select('code name').lean(),
      Venue.find({}).select('code name').lean(),
    ]);

    const proposals: MergeProposal[] = [
      ...clusterVariants('cohort', mappedSlots.map((s) => s.cohortRaw), cohorts as any[], false),
      ...clusterVariants('educator', mappedSlots.map((s) => s.educatorRaw), educators as any[], true),
      ...clusterVariants('course', mappedSlots.map((s) => s.courseRaw), courses as any[], false),
      ...clusterVariants('venue', mappedSlots.map((s) => s.venueRaw), venues as any[], false),
    ];

    const decisionMap = new Map((decisions || []).map((d) => [d.groupKey, d]));
    for (const prop of proposals) {
      const dec = decisionMap.get(prop.groupKey);
      if (dec) {
        prop.confirmed = dec.confirmed;
        if (dec.canonicalName && dec.canonicalName.trim()) {
          prop.canonicalName = dec.canonicalName.trim();
        }
        if (dec.matchedDbId !== undefined) {
          prop.matchedDbId = dec.matchedDbId || undefined;
        }
      }
    }

    // Apply ONLY confirmed merge mappings onto slots
    const variantReplacement = new Map<string, string>();
    for (const prop of proposals) {
      if (!prop.confirmed) continue;
      for (const v of prop.variants) {
        variantReplacement.set(`${prop.entityType}::${v}`, prop.canonicalName);
      }
    }

    const updatedSlots = mappedSlots.map((s) => ({
      ...s,
      cohortRaw: variantReplacement.get(`cohort::${s.cohortRaw}`) || s.cohortRaw,
      educatorRaw: s.educatorRaw
        ? variantReplacement.get(`educator::${s.educatorRaw}`) || s.educatorRaw
        : '',
      courseRaw: variantReplacement.get(`course::${s.courseRaw}`) || s.courseRaw,
      venueRaw: s.venueRaw ? variantReplacement.get(`venue::${s.venueRaw}`) || s.venueRaw : '',
    }));

    const unconfirmedMergeGroups = proposals.filter((p) => !p.confirmed).length;

    return {
      reconciliation: {
        mergeProposals: proposals,
        proposedTimeConfig,
        stats: {
          totalSlots: updatedSlots.length,
          distinctCohorts: new Set(updatedSlots.map((s) => s.cohortRaw).filter(Boolean)).size,
          distinctEducators: new Set(updatedSlots.map((s) => s.educatorRaw).filter(Boolean)).size,
          distinctCourses: new Set(updatedSlots.map((s) => s.courseRaw).filter(Boolean)).size,
          distinctVenues: new Set(updatedSlots.map((s) => s.venueRaw).filter(Boolean)).size,
          unconfirmedMergeGroups,
        },
      },
      updatedSlots,
    };
  });
}
