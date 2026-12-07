// writes the Lean certificate for the honest rule over its exact netlist bytes
// The proof never enumerates inputs: Lean evaluates the netlist on Boolean variables, names the wires that
// depend only on size/age/volume, and splits on those few wires and the three latches.
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { decode } from "../lib/index.js";
import { build } from "./rules.js";
import { PRESETS } from "./presets.js";
import { N_IN, N_OUT, FEE_BPS } from "./schema.js";

export function certificate() {
  const art = build(), els = decode(art.bytes, N_IN);
  const sha = createHash("sha256").update(art.bytes).digest("hex");
  const vars = Array.from({ length: N_IN }, (_, i) => `x${i}`);
  const name = ["false", "true", ...vars];
  const data = [true, true, ...vars.map((_, i) => i > 0)]; // depends on neither isSell nor a latch
  const gates = [], cuts = new Set(); let latch = 0;
  els.forEach((e, j) => {
    const s = 2 + N_IN + j;
    if (e.op === 1) { name[s] = `s${latch++}`; data[s] = false; return; }
    name[s] = `w${s}`; data[s] = data[e.a] && data[e.b];
    gates.push(s);
    if (!data[s]) for (const p of [e.a, e.b]) if (p >= 2 + N_IN && data[p]) cuts.add(p);
  });
  const el = (s) => els[s - 2 - N_IN];
  const expr = (s) => `!(${name[el(s).a]} && ${name[el(s).b]})`;
  const next = els.filter((e) => e.op === 1).map((e) => name[e.d]);
  const outs = els.slice(-N_OUT).map((_, i) => name[2 + N_IN + els.length - N_OUT + i]);
  const mixed = gates.filter((s) => !data[s]);
  const cutList = [...cuts].sort((a, b) => a - b);
  const x = vars.join(" "), X = `[${vars.join(", ")}]`;
  const lets = (list) => list.map((s) => `  let ${name[s]} := ${expr(s)}`).join("\n");

  return `import Rules.Wires

/-! Generated. Honest launch rule, schema 1: ${art.nand} NAND, ${art.latch} LATCH, ${art.bytes.length} bytes,
    netlist sha256 ${sha} -/
namespace Rules.FeeNeverRises
open Tap02 Rules
set_option maxRecDepth 100000

def bytes : List Nat := [${[...art.bytes].join(",")}]
def els : List Elem := (decode bytes).getD []
theorem wf : wellFormed ${N_IN} ${N_OUT} els = true := by decide +kernel

/-- one swap: latches s0 s1 s2, inputs x0 (isSell), x1..x6 (size), x7..x11 (age), x12..x17 (volume) -/
def run (s0 s1 s2 : Bool) (x : List Bool) := beat boolDom els ${N_OUT} [s0, s1, s2] x

/-- the gates that see a latch or the direction, as a function of the wires that see neither -/
def core (x0 s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")} : Bool) : List Bool × List Bool :=
${lets(mixed)}
  ([${next.join(", ")}], [${outs.join(", ")}])

theorem factors (s0 s1 s2 ${x} : Bool) :
    ∃ ${cutList.map((s) => name[s]).join(" ")}, run s0 s1 s2 ${X} = core x0 s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")} := by
  let w := sig els [s0, s1, s2] ${X}
  refine ⟨${cutList.map((s) => `w ${s}`).join(", ")}, ?_⟩
  have i0 : w 0 = false := (sig_const els _ _).1
  have i1 : w 1 = true := (sig_const els _ _).2
  have i2 : w 2 = x0 := sig_input els _ _ 0 (by simp)
${els.map((e, j) => ({ e, s: 2 + N_IN + j, j })).filter(({ e, s }) => e.op === 1 || !data[s]).map(({ e, s, j }) => e.op === 1
    ? `  have h${s} : w ${s} = ${name[s]} :=\n    sig_latch els _ _ ${j} ${e.d} ${s} (by decide +kernel) (by simp)`
    : `  have h${s} : w ${s} = !(w ${e.a} && w ${e.b}) :=\n    sig_nand els _ _ ${j} ${e.a} ${e.b} ${s} (by decide +kernel) (by simp) (by omega) (by omega)`).join("\n")}
  have shape : latchDs els = [${els.filter((e) => e.op === 1).map((e) => e.d).join(", ")}] ∧ els.length = ${els.length} := by decide +kernel
  have out : run s0 s1 s2 ${X} =
      ([${els.filter((e) => e.op === 1).map((e) => `w ${e.d}`).join(", ")}], [${outs.map((_, i) => `w ${2 + N_IN + els.length - N_OUT + i}`).join(", ")}]) := by
    unfold run
    rw [(beat_sig els ${N_OUT} _ _).mpr (by simp [shape.2]), shape.1, shape.2]
    rfl
  rw [out]
  simp only [core, ${[...mixed].reverse().concat(els.map((e, j) => 2 + N_IN + j).filter((s) => el(s).op === 1)).map((s) => `h${s}`).join(", ")}, i0, i1, i2]

def feeBps : List Nat := [${FEE_BPS.join(", ")}]
def allowed (r : List Bool × List Bool) : Bool := r.2.getD 0 false
def fee (r : List Bool × List Bool) : Nat :=
  feeBps.getD ((r.2.getD 1 false).toNat + 2 * (r.2.getD 2 false).toNat + 4 * (r.2.getD 3 false).toNat) 0
/-- the fee of the phase a swap leaves behind -/
def feeOf (n0 n1 n2 : Bool) : Nat :=
  fee ([], [true, !n0 || n1, n1 && !n2, !n1])

def Good (s0 s1 s2 : Bool) (r : List Bool × List Bool) : Prop :=
  ∃ n0 n1 n2, r.1 = [n0, n1, n2] ∧ (s0 → n0) ∧ (s1 → n1) ∧ (s2 → n2) ∧ (allowed r → fee r = feeOf n0 n1 n2)

theorem core_good (x0 s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")} : Bool) :
    Good s0 s1 s2 (core x0 s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")}) := by
  refine ⟨_, _, _, rfl, ?_⟩
  revert x0 s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")}
  decide

theorem core_sell (s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")} : Bool) :
    allowed (core true s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")}) = true := by
  revert s0 s1 s2 ${cutList.map((s) => name[s]).join(" ")}
  decide

theorem feeOf_antitone : ∀ a b c a' b' c' : Bool, (a → a') → (b → b') → (c → c') → feeOf a' b' c' ≤ feeOf a b c := by
  decide

theorem good (s0 s1 s2 ${x} : Bool) : Good s0 s1 s2 (run s0 s1 s2 ${X}) := by
  obtain ⟨${cutList.map((s) => name[s]).join(", ")}, h⟩ := factors s0 s1 s2 ${x}
  rw [h]
  exact core_good ..

/-- a sell is never denied, in any state -/
theorem always_sell (s0 s1 s2 ${vars.slice(1).join(" ")} : Bool) :
    allowed (run s0 s1 s2 [true, ${vars.slice(1).join(", ")}]) = true := by
  obtain ⟨${cutList.map((s) => name[s]).join(", ")}, h⟩ := factors s0 s1 s2 true ${vars.slice(1).join(" ")}
  rw [h]
  exact core_sell ..

/-- After an allowed swap x, no allowed later swap y pays more than x did. The latches only move up, so by
    induction on the swaps in between the fee never rises. -/
theorem fee_never_rises (s0 s1 s2 ${x} ${vars.map((v) => v.replace("x", "y")).join(" ")} : Bool)
    (ha : allowed (run s0 s1 s2 ${X})) :
    ∃ n0 n1 n2, (run s0 s1 s2 ${X}).1 = [n0, n1, n2] ∧
      (allowed (run n0 n1 n2 ${X.replaceAll("x", "y")}) →
        fee (run n0 n1 n2 ${X.replaceAll("x", "y")}) ≤ fee (run s0 s1 s2 ${X})) := by
  obtain ⟨n0, n1, n2, hn, _, _, _, hf⟩ := good s0 s1 s2 ${x}
  refine ⟨n0, n1, n2, hn, fun hb => ?_⟩
  obtain ⟨m0, m1, m2, _, h0, h1, h2, hg⟩ := good n0 n1 n2 ${vars.map((v) => v.replace("x", "y")).join(" ")}
  rw [hg hb, hf ha]
  exact feeOf_antitone _ _ _ _ _ _ h0 h1 h2

#print axioms fee_never_rises
#print axioms always_sell
end Rules.FeeNeverRises
`;
}

// the flat presets read no input at all, so one equation over 18 Boolean variables says everything
export function flatCertificate() {
  const vars = Array.from({ length: N_IN }, (_, i) => `x${i}`), X = `[${vars.join(", ")}]`;
  const one = (key, name) => {
    const art = PRESETS.find((p) => p.key === key).build();
    const sha = createHash("sha256").update(art.bytes).digest("hex");
    const tier = FEE_BPS.indexOf(key === "flat1" ? 100 : 0);
    const out = [true, tier & 1, (tier >> 1) & 1, (tier >> 2) & 1].map((b) => String(Boolean(b))).join(", ");
    return `namespace ${name}
/-- ${art.nand} NAND, no LATCH, ${art.bytes.length} bytes, netlist sha256 ${sha} -/
def bytes : List Nat := [${[...art.bytes].join(",")}]
def els : List Elem := (decode bytes).getD []
theorem wf : wellFormed ${N_IN} ${N_OUT} els = true := by decide +kernel

/-- every swap is allowed at ${FEE_BPS[tier]} basis points and there is no state, so a sell is never denied and the fee
    can never rise -/
theorem every_swap (${vars.join(" ")} : Bool) :
    beat boolDom els ${N_OUT} [] ${X} = ([], [${out}]) := by
  rfl
#print axioms every_swap
end ${name}
`;
  };
  return `import Tap02

/-! Generated. The two flat presets, schema 1. -/
namespace Rules
open Tap02

${one("flat1", "FlatOnePercent")}
${one("free", "NoFee")}
end Rules
`;
}

export const path = new URL("../../lean/Rules/FeeNeverRises.lean", import.meta.url);
export const flatPath = new URL("../../lean/Rules/Flat.lean", import.meta.url);
if (process.argv[1]?.endsWith("gen-lean.js")) {
  writeFileSync(path, certificate());
  writeFileSync(flatPath, flatCertificate());
}
