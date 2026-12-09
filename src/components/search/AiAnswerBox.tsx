import { useState } from "react";
import { Link } from "react-router-dom";
import type { SearchResult } from "../../lib/search";
import { ANSWER_EVIDENCE_BODY_CHARS, ANSWER_MAX_EVIDENCE, type AnswerEvidence } from "../../lib/answerCore";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; answer: string; evidence: AnswerEvidence[]; cached: boolean }
  | { kind: "fallback"; message: string };

/**
 * 出典付き回答（試験運用）。検索結果の上位の公開データだけを根拠として /api/answer に送り、生成AIが要約した文を表示する。
 * 回答の数字と根拠番号はサーバーで機械的に検査済み。使えないとき・根拠が足りないときは通常の検索結果のまま。
 */
export function AiAnswerBox({ question, results, bodiesLoaded }: { question: string; results: SearchResult[]; bodiesLoaded: boolean }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const evidence: AnswerEvidence[] = results.slice(0, ANSWER_MAX_EVIDENCE).map((r) => ({
    id: r.entry.id,
    title: r.entry.title ?? "",
    description: r.entry.description ?? "",
    date: r.entry.date ?? "",
    body: (r.entry.content ?? "").slice(0, ANSWER_EVIDENCE_BODY_CHARS * 2),
    url: r.entry.url,
  }));

  const ask = async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/answer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, evidence }),
      });
      const p = (await res.json()) as { ok: boolean; answer?: string; message?: string; cached?: boolean };
      if (p.ok && p.answer) setState({ kind: "done", answer: p.answer, evidence, cached: !!p.cached });
      else setState({ kind: "fallback", message: p.message ?? "AIによる回答は利用できません。通常の検索結果をご覧ください。" });
    } catch {
      setState({ kind: "fallback", message: "AIによる回答は利用できません。通常の検索結果をご覧ください。" });
    }
  };

  if (evidence.length === 0) return null;
  return (
    <div className="mt-3 rounded-lg border border-outline-variant p-3">
      <h3 className="text-sm font-semibold text-on-surface">生成AIによる要約（試験運用）</h3>
      <p className="text-xs leading-relaxed text-on-surface-variant">
        下の検索結果の上位{evidence.length}件（当サイトの公開データ）だけを根拠に、生成AIが要約します。数字は根拠に書かれている値だけを使い、根拠にない数字が出た回答は表示しません。要約は誤ることがあるため、必ず根拠の資料をご確認ください。
      </p>
      {state.kind === "idle" && (
        <button
          type="button"
          onClick={ask}
          disabled={!bodiesLoaded}
          className={`mt-2 inline-flex min-h-11 items-center rounded-full border border-outline-variant px-4 text-sm text-primary disabled:opacity-50 ${linkClass}`}
        >
          {bodiesLoaded ? "根拠から要約する" : "検索データを読み込み中…"}
        </button>
      )}
      {state.kind === "loading" && <p className="mt-2 text-sm text-on-surface-variant">要約しています…</p>}
      {state.kind === "fallback" && <p className="mt-2 text-sm text-on-surface-variant">{state.message}</p>}
      {state.kind === "done" && (
        <div className="mt-2 space-y-2">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-on-surface">
            {state.answer.normalize("NFKC").split(/(\[\d{1,2}\])/).map((part, i) => {
              const m = part.match(/^\[(\d{1,2})\]$/);
              const ev = m ? state.evidence[Number(m[1]) - 1] : null;
              return ev ? (
                <Link key={i} to={ev.url} className={`text-primary underline ${linkClass}`} aria-label={`根拠${m![1]}：${ev.title}`}>
                  [{m![1]}]
                </Link>
              ) : (
                <span key={i}>{part}</span>
              );
            })}
          </p>
          <ol className="list-decimal pl-5 text-xs text-on-surface-variant">
            {state.evidence.map((e) => (
              <li key={e.id}>
                <Link to={e.url} className={`text-primary underline ${linkClass}`}>
                  {e.title}
                </Link>
                {e.date && `（${e.date}）`}
              </li>
            ))}
          </ol>
          {state.cached && <p className="text-xs text-on-surface-variant">同じ質問への回答を再表示しています。</p>}
        </div>
      )}
    </div>
  );
}
