/**
 * 政治資金収支報告書（src/data/politicalFundReports.json）の金額の重点監査。
 *
 * 当サイトの転記（読み取り）誤り（令和6年分で3件、2026-12-02訂正、dataCorrections.json corr-001〜003）を
 * 受けて、同じ種類の誤りを機械的に見つけるための監査。scripts/validate-political-funds.mjs（基本検証）
 * と重複しない「金額どうしの整合」だけを対象にする。団体・年分が追加されてもそのまま使える。
 *
 * 監査項目（code）：
 *   balance        前年繰越額＋本年収入額−本年支出額＝翌年繰越額（4値すべて登録済みの場合）
 *   grossIncome    注記に原本の「収入総額」が書かれている場合、前年繰越額＋本年収入額と一致するか
 *   incomeBreakdown / expenditureBreakdown
 *                  内訳がすべて登録済みなら合計＝総額。一部未登録なら、登録済みの合計が総額を超えないか
 *   continuity     同一団体の連続する年分で、前年の翌年繰越額＝翌年の前年繰越額
 *   amountFormat   金額が0以上の整数か（小数・負数は桁や単位の取り違えの疑い）
 *   magnitude      1億円超（個人後援会規模としては桁違いの疑い）
 *
 * 判定：
 *   error   … 金額どうしが一致しない（原本確認が必要）。ACKNOWLEDGED に原本確認済みの理由がある場合は
 *             acknowledged（確認済みの相違）として扱い、終了コードに影響させない。
 *   warning … 誤りとは限らないが確認を勧めるもの
 *   info    … 未登録のため照合できない項目（推測で埋めない。照合できない事実として記録）
 *
 * 不整合が見つかっても、このスクリプトはデータを書き換えない（原本確認のうえ人手で直す）。
 *
 * 使い方：
 *   node scripts/audit-political-fund-consistency.mjs            … 結果を表示（未確認の error があれば終了コード1）
 *   node scripts/audit-political-fund-consistency.mjs --json <出力先>  … 結果をJSONでも書き出す
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const AMOUNT_FIELDS = ["carriedOverFromPreviousYear", "totalIncome", "totalExpenditure", "carriedOverToNextYear"];
const FIELD_LABEL = {
  carriedOverFromPreviousYear: "前年繰越額",
  totalIncome: "本年収入額",
  totalExpenditure: "本年支出額",
  carriedOverToNextYear: "翌年繰越額",
};
const MAX_REASONABLE_YEN = 100_000_000;

/**
 * 原本で確認したうえで、データの誤りではない（原本どうしの相違など）と判断した相違。
 * key は `${code}:${reportId}`。理由には確認した原本と確認日を書く。
 */
export const ACKNOWLEDGED = {
  "continuity:pfr-pf-org-005-r3":
    "資料どうしの相違。令和2年分は県公表の「収支報告書の要旨」（8034_20211126200638-1.pdf 26ページ、活字）の翌年繰越額624,695円、令和3年分は報告書本体（2021/sonota/documents/072.pdf、手書き）の前年からの繰越額624,965円で、当サイトの登録値はどちらも資料どおり（2026-12-09、要旨は2つのAIの独立した読み取りとページ画像で確認。人による原本照合ではない）。令和2年分の報告書本体・訂正報告書は未確認のため、どちらが正しいかは判断しない。両方の報告書に interYearDiscrepancy として記録し、画面に表示している。",
  "continuity:pfr-pf-org-015-r7":
    "原本どうしの相違。令和6年分の原本（104008_20260109102356-1.pdf 2ページ）の翌年への繰越額は368,644円、令和7年分の原本（2025/sonota/documents/362.pdf 2ページ、活字）の前年からの繰越額は3,368,644円で、当サイトの登録値はどちらも原本どおり（2026-12-02 両原本を目視で再確認）。どちらが正しいかは当サイトでは判断しない。",
};

const yen = (n) => `${Number(n).toLocaleString("ja-JP")}円`;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** 「令和6年分」→ 6。判別できなければ null。 */
export function reiwaYear(label) {
  const m = String(label ?? "").match(/令和(\d+)年分/);
  return m ? Number(m[1]) : null;
}

/** 2つの金額の違いが桁ずれ・先頭の数字の違いで説明できるかを短く説明する（判定の補助。断定はしない）。 */
export function describeDigitDifference(a, b) {
  if (!isNum(a) || !isNum(b) || a === b) return null;
  const [lo, hi] = a < b ? [a, b] : [b, a];
  if (lo > 0 && (hi === lo * 10 || hi === lo * 100 || hi === lo * 1000)) return "桁が1つ以上ずれている可能性";
  const sa = String(a);
  const sb = String(b);
  if (sa.length !== sb.length && (sa.endsWith(sb) || sb.endsWith(sa))) return "先頭に数字が1つ多い（または少ない）可能性";
  if (sa.length === sb.length) {
    let diff = 0;
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) diff++;
    if (diff === 1) return "1桁だけ数字が異なる（読み取り誤りの可能性）";
  }
  return null;
}

function sumBreakdown(breakdown) {
  const values = Object.values(breakdown ?? {});
  const known = values.filter(isNum);
  return {
    total: known.reduce((a, b) => a + b, 0),
    knownCount: known.length,
    unknownCount: values.length - known.length,
  };
}

/**
 * @param {Array<object>} reports politicalFundReports.json の配列
 * @param {{ acknowledged?: Record<string,string> }} [options]
 */
export function auditPoliticalFundReports(reports, options = {}) {
  const acknowledged = options.acknowledged ?? ACKNOWLEDGED;
  const findings = [];
  const push = (severity, code, reportId, message, extra = {}) => {
    const key = `${code}:${reportId}`;
    if (severity === "error" && acknowledged[key]) {
      findings.push({ severity: "acknowledged", code, reportId, message, acknowledgedReason: acknowledged[key], ...extra });
    } else {
      findings.push({ severity, code, reportId, message, ...extra });
    }
  };

  const checked = { balance: 0, grossIncome: 0, incomeBreakdown: 0, expenditureBreakdown: 0, continuity: 0 };

  for (const r of reports) {
    const id = r.id ?? "(ID不明)";

    // --- amountFormat / magnitude ---
    for (const f of AMOUNT_FIELDS) {
      const v = r[f];
      if (v === null || v === undefined) continue;
      if (!isNum(v) || !Number.isInteger(v) || v < 0) {
        push("error", "amountFormat", id, `${FIELD_LABEL[f]}が0以上の整数ではありません（${v}）`, { field: f });
      } else if (v > MAX_REASONABLE_YEN) {
        push("warning", "magnitude", id, `${FIELD_LABEL[f]}が1億円を超えています（${yen(v)}）。桁の確認を推奨`, { field: f });
      }
    }

    // --- balance ---
    const [prev, inc, exp, next] = AMOUNT_FIELDS.map((f) => r[f]);
    if ([prev, inc, exp, next].every(isNum)) {
      checked.balance++;
      const expected = prev + inc - exp;
      if (expected !== next) {
        push("error", "balance", id, `前年繰越額${yen(prev)}＋本年収入額${yen(inc)}−本年支出額${yen(exp)}＝${yen(expected)}が、翌年繰越額${yen(next)}と一致しません`, {
          expected,
          actual: next,
          hint: describeDigitDifference(expected, next),
        });
      }
    } else {
      const missing = AMOUNT_FIELDS.filter((f) => !isNum(r[f])).map((f) => FIELD_LABEL[f]);
      push("info", "balance", id, `${missing.join("・")}が未登録のため、収支の照合ができません`);
    }

    // --- grossIncome（注記に原本の収入総額があれば照合） ---
    const gross = String(r.notes ?? "").match(/収入総額\s*([\d,]+)\s*円/);
    if (gross && isNum(prev) && isNum(inc)) {
      checked.grossIncome++;
      const g = Number(gross[1].replace(/,/g, ""));
      if (g !== prev + inc) {
        push("error", "grossIncome", id, `注記の収入総額${yen(g)}が、前年繰越額＋本年収入額＝${yen(prev + inc)}と一致しません`, {
          expected: prev + inc,
          actual: g,
          hint: describeDigitDifference(g, prev + inc),
        });
      }
    }

    // --- breakdowns ---
    for (const [code, total, breakdown, label] of [
      ["incomeBreakdown", inc, r.incomeBreakdown, "収入"],
      ["expenditureBreakdown", exp, r.expenditureBreakdown, "支出"],
    ]) {
      if (!isNum(total)) continue;
      if (breakdown === null || breakdown === undefined) {
        if (total > 0) push("info", code, id, `${label}の内訳が未登録のため、${label}総額${yen(total)}との照合ができません`);
        continue;
      }
      checked[code]++;
      const s = sumBreakdown(breakdown);
      if (s.unknownCount === 0 || s.total > total) {
        if (s.total !== total) {
          push("error", code, id, `${label}の内訳の合計${yen(s.total)}が、${label}総額${yen(total)}と一致しません`, {
            expected: total,
            actual: s.total,
            hint: describeDigitDifference(s.total, total),
          });
        }
      } else if (s.total < total && s.knownCount > 0 && describeDigitDifference(s.total, total) === "桁が1つ以上ずれている可能性") {
        push("warning", code, id, `${label}の内訳のうち${s.unknownCount}項目が未登録だが、登録済みの合計${yen(s.total)}と${label}総額${yen(total)}が桁違いの関係にある（読み取り誤りの可能性。原本確認を推奨）`, {
          expected: total,
          actual: s.total,
        });
      } else if (s.total < total) {
        push("info", code, id, `${label}の内訳のうち${s.unknownCount}項目が未登録で、登録済みの合計${yen(s.total)}は${label}総額${yen(total)}より${yen(total - s.total)}少ない（未登録分の照合ができません）`);
      }
    }
  }

  // --- continuity ---
  const byOrg = new Map();
  for (const r of reports) {
    const y = reiwaYear(r.fiscalYear);
    if (y === null) continue;
    if (!byOrg.has(r.organizationId)) byOrg.set(r.organizationId, new Map());
    byOrg.get(r.organizationId).set(y, r);
  }
  for (const [orgId, years] of byOrg) {
    const sortedYears = [...years.keys()].sort((a, b) => a - b);
    for (let i = 1; i < sortedYears.length; i++) {
      const y0 = sortedYears[i - 1];
      const y1 = sortedYears[i];
      const before = years.get(y0);
      const after = years.get(y1);
      if (y1 !== y0 + 1) {
        push("info", "continuity", after.id, `${orgId}の令和${y0 + 1}年分〜令和${y1 - 1}年分が未登録のため、繰越額の連続性を照合できません`);
        continue;
      }
      const a = before.carriedOverToNextYear;
      const b = after.carriedOverFromPreviousYear;
      if (isNum(a) && isNum(b)) {
        checked.continuity++;
        if (a !== b) {
          push("error", "continuity", after.id, `令和${y0}年分の翌年繰越額${yen(a)}と、令和${y1}年分の前年繰越額${yen(b)}が一致しません（${before.id} → ${after.id}）`, {
            expected: a,
            actual: b,
            previousReportId: before.id,
            hint: describeDigitDifference(a, b),
          });
        }
      } else {
        const which = [!isNum(a) ? `令和${y0}年分の翌年繰越額` : null, !isNum(b) ? `令和${y1}年分の前年繰越額` : null].filter(Boolean);
        const ref = isNum(a) ? `（令和${y0}年分の翌年繰越額は${yen(a)}）` : isNum(b) ? `（令和${y1}年分の前年繰越額は${yen(b)}）` : "";
        push("info", "continuity", after.id, `${which.join("・")}が未登録のため、繰越額の連続性を照合できません${ref}。推測では補完しません`, {
          previousReportId: before.id,
        });
      }
    }
  }

  const count = (s) => findings.filter((f) => f.severity === s).length;
  return {
    reportCount: reports.length,
    organizationCount: byOrg.size,
    checked,
    summary: { error: count("error"), acknowledged: count("acknowledged"), warning: count("warning"), info: count("info") },
    findings,
  };
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const reports = JSON.parse(readFileSync(join(root, "src/data/politicalFundReports.json"), "utf8"));
  const result = auditPoliticalFundReports(reports);
  const order = { error: 0, acknowledged: 1, warning: 2, info: 3 };
  const label = { error: "ERR", acknowledged: "ACK", warning: "WARN", info: "INFO" };
  for (const f of [...result.findings].sort((x, y) => order[x.severity] - order[y.severity])) {
    console.log(`[${label[f.severity]}] ${f.code} ${f.reportId}: ${f.message}${f.hint ? `（${f.hint}）` : ""}`);
    if (f.acknowledgedReason) console.log(`       確認済み：${f.acknowledgedReason}`);
  }
  const c = result.checked;
  console.log(
    `[audit-political-fund-consistency] 報告書${result.reportCount}件・${result.organizationCount}団体／照合：収支${c.balance}件・収入総額${c.grossIncome}件・収入内訳${c.incomeBreakdown}件・支出内訳${c.expenditureBreakdown}件・繰越の連続性${c.continuity}組／error=${result.summary.error} acknowledged=${result.summary.acknowledged} warning=${result.summary.warning} info=${result.summary.info}`,
  );
  const jsonIdx = process.argv.indexOf("--json");
  if (jsonIdx !== -1 && process.argv[jsonIdx + 1]) {
    writeFileSync(resolve(process.argv[jsonIdx + 1]), JSON.stringify(result, null, 2) + "\n");
  }
  if (result.summary.error > 0) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
