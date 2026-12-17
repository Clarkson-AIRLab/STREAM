// One calculation step, shared by stream-compute (which runs it) and stream-mcp (local tests only).
import "./engine.js";
// deno-lint-ignore no-explicit-any
type Any = any;
const ENGINE: Any = (globalThis as Any).STREAM;

export function computeLocal(op: string, p: Any): Any {
  if (op === "run") return ENGINE.run(p.job);
  if (op === "predict") return ENGINE.retrieve(Object.assign({}, p.job, { predictOnly: true }));
  if (op === "eval") return ENGINE.retrieve(p.job);
  throw new Error("unknown compute op " + op);
}
