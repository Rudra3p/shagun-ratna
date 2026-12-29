// Lightweight in-memory fuzzy search replacing MongoDB Atlas `$search`
// over the small `search_index` projection table (<1ms CPU on Workers).
// Supports maxEdits: 2 and prefixLength: 0 so typos like "solver" -> "silver"
// and "guld" -> "gold" resolve identically to the prior Atlas index.

export interface SearchIndexRow {
  productRefId: string;
  keyword: string;
  category: string[];
}

export interface SearchMatch {
  productRefId: string;
  score: number;
  matchedTerm: string;
}

function damerauLevenshtein(a: string, b: string, maxDist = 2): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  // Bounded DP rows for minimal allocations
  let prev2 = new Uint16Array(lenB + 1);
  let prev1 = new Uint16Array(lenB + 1);
  let curr = new Uint16Array(lenB + 1);

  for (let j = 0; j <= lenB; j++) prev1[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        prev1[j] + 1,       // deletion
        curr[j - 1] + 1,    // insertion
        prev1[j - 1] + cost // substitution
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, prev2[j - 2] + 1); // transposition ("sliver" -> "silver")
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev2;
    prev2 = prev1;
    prev1 = curr;
    curr = tmp;
  }

  return prev1[lenB];
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function fuzzySearchIndex(
  rows: SearchIndexRow[],
  rawQuery: string,
  maxEdits = 2
): SearchMatch[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const matches: SearchMatch[] = [];

  for (const row of rows) {
    const keyword = (row.keyword || "").toLowerCase();
    const categories = Array.isArray(row.category) ? row.category : [];
    const candidateTerms = [
      ...categories.map((c) => c.toLowerCase()),
      ...tokenize(keyword),
      ...categories.flatMap((c) => tokenize(c)),
    ];

    let totalScore = 0;
    let bestTerm = "";
    let bestTermScore = 0;
    let matchedCount = 0;

    // Exact phrase bonus
    if (keyword.includes(query)) {
      totalScore += 20;
      matchedCount = queryTokens.length;
      bestTerm = row.keyword;
      bestTermScore = 20;
    } else if (categories.some((c) => c.toLowerCase() === query)) {
      const exactCat = categories.find((c) => c.toLowerCase() === query) || "";
      totalScore += 18;
      matchedCount = queryTokens.length;
      bestTerm = exactCat;
      bestTermScore = 18;
    } else {
      for (const qToken of queryTokens) {
        let tokenBest = 0;
        let tokenTerm = "";

        for (const cand of candidateTerms) {
          if (cand === qToken) {
            if (10 > tokenBest) {
              tokenBest = 10;
              tokenTerm = cand;
            }
            break;
          }
          if (qToken.length >= 2 && cand.startsWith(qToken)) {
            if (7 > tokenBest) {
              tokenBest = 7;
              tokenTerm = cand;
            }
            continue;
          }
          if (qToken.length >= 3 && cand.includes(qToken)) {
            if (5 > tokenBest) {
              tokenBest = 5;
              tokenTerm = cand;
            }
            continue;
          }
          // Avoid fuzzy-matching ultra-short tokens into unrelated words
          const allowedEdits = qToken.length <= 2 ? 0 : qToken.length <= 4 ? Math.min(1, maxEdits) : maxEdits;
          if (allowedEdits > 0) {
            const dist = damerauLevenshtein(qToken, cand, allowedEdits);
            if (dist <= allowedEdits) {
              const fuzzyScore = 4 - dist; // dist=1 -> 3, dist=2 -> 2
              if (fuzzyScore > tokenBest) {
                tokenBest = fuzzyScore;
                tokenTerm = cand;
              }
            }
          }
        }

        if (tokenBest > 0) {
          matchedCount += 1;
          totalScore += tokenBest;
          if (tokenBest > bestTermScore) {
            bestTermScore = tokenBest;
            bestTerm = tokenTerm;
          }
        }
      }
    }

    if (matchedCount > 0) {
      // Strongly prefer rows matching all query tokens
      if (matchedCount === queryTokens.length) totalScore += 5;
      matches.push({
        productRefId: row.productRefId,
        score: totalScore,
        matchedTerm: bestTerm,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  return matches;
}
