import Rules.Wires

/-! Generated. Honest launch rule, schema 1: 99 NAND, 3 LATCH, 705 bytes,
    netlist sha256 5f354f79315064985ad515ecc9b156f5a8cb2ebe36850f1936ad14254b07aa87 -/
namespace Rules.FeeNeverRises
open Tap02 Rules
set_option maxRecDepth 100000

def bytes : List Nat := [1,0,0,46,1,0,0,61,1,0,0,77,0,0,0,9,0,0,9,0,0,0,9,0,0,10,0,0,0,24,0,0,24,0,0,0,11,0,0,25,0,0,0,12,0,0,12,0,0,0,26,0,0,27,0,0,0,13,0,0,13,0,0,0,28,0,0,28,0,0,0,29,0,0,30,0,0,0,14,0,0,14,0,0,0,15,0,0,15,0,0,0,16,0,0,16,0,0,0,33,0,0,34,0,0,0,17,0,0,17,0,0,0,35,0,0,35,0,0,0,36,0,0,37,0,0,0,18,0,0,18,0,0,0,38,0,0,38,0,0,0,39,0,0,40,0,0,0,19,0,0,41,0,0,0,42,0,0,42,0,0,0,31,0,0,43,0,0,0,20,0,0,20,0,0,0,44,0,0,45,0,0,0,10,0,0,10,0,0,0,11,0,0,11,0,0,0,47,0,0,48,0,0,0,12,0,0,49,0,0,0,29,0,0,50,0,0,0,32,0,0,33,0,0,0,16,0,0,52,0,0,0,36,0,0,53,0,0,0,54,0,0,54,0,0,0,39,0,0,55,0,0,0,19,0,0,56,0,0,0,57,0,0,57,0,0,0,51,0,0,58,0,0,0,21,0,0,21,0,0,0,59,0,0,60,0,0,0,23,0,0,47,0,0,0,11,0,0,62,0,0,0,63,0,0,63,0,0,0,12,0,0,64,0,0,0,29,0,0,65,0,0,0,14,0,0,15,0,0,0,67,0,0,67,0,0,0,16,0,0,68,0,0,0,36,0,0,69,0,0,0,70,0,0,70,0,0,0,39,0,0,71,0,0,0,19,0,0,72,0,0,0,73,0,0,73,0,0,0,66,0,0,74,0,0,0,22,0,0,22,0,0,0,75,0,0,76,0,0,0,4,0,0,4,0,0,0,5,0,0,5,0,0,0,78,0,0,79,0,0,0,6,0,0,6,0,0,0,80,0,0,80,0,0,0,81,0,0,82,0,0,0,7,0,0,7,0,0,0,83,0,0,83,0,0,0,84,0,0,85,0,0,0,8,0,0,86,0,0,0,87,0,0,87,0,0,0,3,0,0,4,0,0,0,79,0,0,89,0,0,0,90,0,0,90,0,0,0,81,0,0,91,0,0,0,92,0,0,92,0,0,0,84,0,0,93,0,0,0,8,0,0,94,0,0,0,46,0,0,95,0,0,0,79,0,0,81,0,0,0,97,0,0,97,0,0,0,84,0,0,98,0,0,0,8,0,0,99,0,0,0,61,0,0,100,0,0,0,2,0,0,2,0,0,0,88,0,0,102,0,0,0,96,0,0,101,0,0,0,103,0,0,103,0,0,0,104,0,0,104,0,0,0,105,0,0,106,0,0,0,107,0,0,107,0,0,0,77,0,0,77,0,0,0,108,0,0,109,0,0,0,61,0,0,61,0,0,0,46,0,0,111,0,0,0,61,0,0,109,0,0,0,113,0,0,113,0,0,0,110,0,0,112,0,0,0,110,0,0,114,0,0,0,110,0,0,111,0,0,0,108,0,0,109,0,0,0,110,0,0,115,0,0,0,116,0,0,116,0,0,0,117,0,0,117]
def els : List Elem := (decode bytes).getD []
theorem wf : wellFormed 18 4 els = true := by decide +kernel

/-- one swap: latches s0 s1 s2, inputs x0 (isSell), x1..x6 (size), x7..x11 (age), x12..x17 (volume) -/
def run (s0 s1 s2 : Bool) (x : List Bool) := beat boolDom els 4 [s0, s1, s2] x

/-- the gates that see a latch or the direction, as a function of the wires that see neither -/
def core (x0 s0 s1 s2 w44 w59 w75 w88 w95 w100 : Bool) : List Bool × List Bool :=
  let w45 := !(s0 && s0)
  let w46 := !(w44 && w45)
  let w60 := !(s1 && s1)
  let w61 := !(w59 && w60)
  let w76 := !(s2 && s2)
  let w77 := !(w75 && w76)
  let w96 := !(w46 && w95)
  let w101 := !(w61 && w100)
  let w102 := !(x0 && x0)
  let w103 := !(w88 && w102)
  let w104 := !(w96 && w101)
  let w105 := !(w103 && w103)
  let w106 := !(w104 && w104)
  let w107 := !(w105 && w106)
  let w108 := !(w107 && w107)
  let w109 := !(w77 && w77)
  let w110 := !(w108 && w109)
  let w111 := !(w61 && w61)
  let w112 := !(w46 && w111)
  let w113 := !(w61 && w109)
  let w114 := !(w113 && w113)
  let w115 := !(w110 && w112)
  let w116 := !(w110 && w114)
  let w117 := !(w110 && w111)
  let w118 := !(w108 && w109)
  let w119 := !(w110 && w115)
  let w120 := !(w116 && w116)
  let w121 := !(w117 && w117)
  ([w46, w61, w77], [w118, w119, w120, w121])

theorem factors (s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) :
    ∃ w44 w59 w75 w88 w95 w100, run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17] = core x0 s0 s1 s2 w44 w59 w75 w88 w95 w100 := by
  let w := sig els [s0, s1, s2] [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17]
  refine ⟨w 44, w 59, w 75, w 88, w 95, w 100, ?_⟩
  have i0 : w 0 = false := (sig_const els _ _).1
  have i1 : w 1 = true := (sig_const els _ _).2
  have i2 : w 2 = x0 := sig_input els _ _ 0 (by simp)
  have h20 : w 20 = s0 :=
    sig_latch els _ _ 0 46 20 (by decide +kernel) (by simp)
  have h21 : w 21 = s1 :=
    sig_latch els _ _ 1 61 21 (by decide +kernel) (by simp)
  have h22 : w 22 = s2 :=
    sig_latch els _ _ 2 77 22 (by decide +kernel) (by simp)
  have h45 : w 45 = !(w 20 && w 20) :=
    sig_nand els _ _ 25 20 20 45 (by decide +kernel) (by simp) (by omega) (by omega)
  have h46 : w 46 = !(w 44 && w 45) :=
    sig_nand els _ _ 26 44 45 46 (by decide +kernel) (by simp) (by omega) (by omega)
  have h60 : w 60 = !(w 21 && w 21) :=
    sig_nand els _ _ 40 21 21 60 (by decide +kernel) (by simp) (by omega) (by omega)
  have h61 : w 61 = !(w 59 && w 60) :=
    sig_nand els _ _ 41 59 60 61 (by decide +kernel) (by simp) (by omega) (by omega)
  have h76 : w 76 = !(w 22 && w 22) :=
    sig_nand els _ _ 56 22 22 76 (by decide +kernel) (by simp) (by omega) (by omega)
  have h77 : w 77 = !(w 75 && w 76) :=
    sig_nand els _ _ 57 75 76 77 (by decide +kernel) (by simp) (by omega) (by omega)
  have h96 : w 96 = !(w 46 && w 95) :=
    sig_nand els _ _ 76 46 95 96 (by decide +kernel) (by simp) (by omega) (by omega)
  have h101 : w 101 = !(w 61 && w 100) :=
    sig_nand els _ _ 81 61 100 101 (by decide +kernel) (by simp) (by omega) (by omega)
  have h102 : w 102 = !(w 2 && w 2) :=
    sig_nand els _ _ 82 2 2 102 (by decide +kernel) (by simp) (by omega) (by omega)
  have h103 : w 103 = !(w 88 && w 102) :=
    sig_nand els _ _ 83 88 102 103 (by decide +kernel) (by simp) (by omega) (by omega)
  have h104 : w 104 = !(w 96 && w 101) :=
    sig_nand els _ _ 84 96 101 104 (by decide +kernel) (by simp) (by omega) (by omega)
  have h105 : w 105 = !(w 103 && w 103) :=
    sig_nand els _ _ 85 103 103 105 (by decide +kernel) (by simp) (by omega) (by omega)
  have h106 : w 106 = !(w 104 && w 104) :=
    sig_nand els _ _ 86 104 104 106 (by decide +kernel) (by simp) (by omega) (by omega)
  have h107 : w 107 = !(w 105 && w 106) :=
    sig_nand els _ _ 87 105 106 107 (by decide +kernel) (by simp) (by omega) (by omega)
  have h108 : w 108 = !(w 107 && w 107) :=
    sig_nand els _ _ 88 107 107 108 (by decide +kernel) (by simp) (by omega) (by omega)
  have h109 : w 109 = !(w 77 && w 77) :=
    sig_nand els _ _ 89 77 77 109 (by decide +kernel) (by simp) (by omega) (by omega)
  have h110 : w 110 = !(w 108 && w 109) :=
    sig_nand els _ _ 90 108 109 110 (by decide +kernel) (by simp) (by omega) (by omega)
  have h111 : w 111 = !(w 61 && w 61) :=
    sig_nand els _ _ 91 61 61 111 (by decide +kernel) (by simp) (by omega) (by omega)
  have h112 : w 112 = !(w 46 && w 111) :=
    sig_nand els _ _ 92 46 111 112 (by decide +kernel) (by simp) (by omega) (by omega)
  have h113 : w 113 = !(w 61 && w 109) :=
    sig_nand els _ _ 93 61 109 113 (by decide +kernel) (by simp) (by omega) (by omega)
  have h114 : w 114 = !(w 113 && w 113) :=
    sig_nand els _ _ 94 113 113 114 (by decide +kernel) (by simp) (by omega) (by omega)
  have h115 : w 115 = !(w 110 && w 112) :=
    sig_nand els _ _ 95 110 112 115 (by decide +kernel) (by simp) (by omega) (by omega)
  have h116 : w 116 = !(w 110 && w 114) :=
    sig_nand els _ _ 96 110 114 116 (by decide +kernel) (by simp) (by omega) (by omega)
  have h117 : w 117 = !(w 110 && w 111) :=
    sig_nand els _ _ 97 110 111 117 (by decide +kernel) (by simp) (by omega) (by omega)
  have h118 : w 118 = !(w 108 && w 109) :=
    sig_nand els _ _ 98 108 109 118 (by decide +kernel) (by simp) (by omega) (by omega)
  have h119 : w 119 = !(w 110 && w 115) :=
    sig_nand els _ _ 99 110 115 119 (by decide +kernel) (by simp) (by omega) (by omega)
  have h120 : w 120 = !(w 116 && w 116) :=
    sig_nand els _ _ 100 116 116 120 (by decide +kernel) (by simp) (by omega) (by omega)
  have h121 : w 121 = !(w 117 && w 117) :=
    sig_nand els _ _ 101 117 117 121 (by decide +kernel) (by simp) (by omega) (by omega)
  have shape : latchDs els = [46, 61, 77] ∧ els.length = 102 := by decide +kernel
  have out : run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17] =
      ([w 46, w 61, w 77], [w 118, w 119, w 120, w 121]) := by
    unfold run
    rw [(beat_sig els 4 _ _).mpr (by simp [shape.2]), shape.1, shape.2]
    rfl
  rw [out]
  simp only [core, h121, h120, h119, h118, h117, h116, h115, h114, h113, h112, h111, h110, h109, h108, h107, h106, h105, h104, h103, h102, h101, h96, h77, h76, h61, h60, h46, h45, h20, h21, h22, i0, i1, i2]

def feeBps : List Nat := [0, 25, 50, 100, 200, 300, 1000, 9000]
def allowed (r : List Bool × List Bool) : Bool := r.2.getD 0 false
def fee (r : List Bool × List Bool) : Nat :=
  feeBps.getD ((r.2.getD 1 false).toNat + 2 * (r.2.getD 2 false).toNat + 4 * (r.2.getD 3 false).toNat) 0
/-- the fee of the phase a swap leaves behind -/
def feeOf (n0 n1 n2 : Bool) : Nat :=
  fee ([], [true, !n0 || n1, n1 && !n2, !n1])

def Good (s0 s1 s2 : Bool) (r : List Bool × List Bool) : Prop :=
  ∃ n0 n1 n2, r.1 = [n0, n1, n2] ∧ (s0 → n0) ∧ (s1 → n1) ∧ (s2 → n2) ∧ (allowed r → fee r = feeOf n0 n1 n2)

theorem core_good (x0 s0 s1 s2 w44 w59 w75 w88 w95 w100 : Bool) :
    Good s0 s1 s2 (core x0 s0 s1 s2 w44 w59 w75 w88 w95 w100) := by
  refine ⟨_, _, _, rfl, ?_⟩
  revert x0 s0 s1 s2 w44 w59 w75 w88 w95 w100
  decide

theorem core_sell (s0 s1 s2 w44 w59 w75 w88 w95 w100 : Bool) :
    allowed (core true s0 s1 s2 w44 w59 w75 w88 w95 w100) = true := by
  revert s0 s1 s2 w44 w59 w75 w88 w95 w100
  decide

theorem feeOf_antitone : ∀ a b c a' b' c' : Bool, (a → a') → (b → b') → (c → c') → feeOf a' b' c' ≤ feeOf a b c := by
  decide

theorem good (s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) : Good s0 s1 s2 (run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17]) := by
  obtain ⟨w44, w59, w75, w88, w95, w100, h⟩ := factors s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17
  rw [h]
  exact core_good ..

/-- a sell is never denied, in any state -/
theorem always_sell (s0 s1 s2 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) :
    allowed (run s0 s1 s2 [true, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17]) = true := by
  obtain ⟨w44, w59, w75, w88, w95, w100, h⟩ := factors s0 s1 s2 true x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17
  rw [h]
  exact core_sell ..

/-- After an allowed swap x, no allowed later swap y pays more than x did. The latches only move up, so by
    induction on the swaps in between the fee never rises. -/
theorem fee_never_rises (s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 y0 y1 y2 y3 y4 y5 y6 y7 y8 y9 y10 y11 y12 y13 y14 y15 y16 y17 : Bool)
    (ha : allowed (run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17])) :
    ∃ n0 n1 n2, (run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17]).1 = [n0, n1, n2] ∧
      (allowed (run n0 n1 n2 [y0, y1, y2, y3, y4, y5, y6, y7, y8, y9, y10, y11, y12, y13, y14, y15, y16, y17]) →
        fee (run n0 n1 n2 [y0, y1, y2, y3, y4, y5, y6, y7, y8, y9, y10, y11, y12, y13, y14, y15, y16, y17]) ≤ fee (run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17])) := by
  obtain ⟨n0, n1, n2, hn, _, _, _, hf⟩ := good s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17
  refine ⟨n0, n1, n2, hn, fun hb => ?_⟩
  obtain ⟨m0, m1, m2, _, h0, h1, h2, hg⟩ := good n0 n1 n2 y0 y1 y2 y3 y4 y5 y6 y7 y8 y9 y10 y11 y12 y13 y14 y15 y16 y17
  rw [hg hb, hf ha]
  exact feeOf_antitone _ _ _ _ _ _ h0 h1 h2

#print axioms fee_never_rises
#print axioms always_sell
end Rules.FeeNeverRises
