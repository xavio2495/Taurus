import Rules.Wires

/-! Generated. Honest launch rule, schema 1: 102 NAND, 3 LATCH, 726 bytes,
    netlist sha256 d2a2e67177cd0935923557772c7641a486ddd266b5c2790ff7a66f44e18ca22d -/
namespace Rules.FeeNeverRises
open Tap02 Rules
set_option maxRecDepth 100000

def bytes : List Nat := [1,0,0,47,1,0,0,63,1,0,0,80,0,0,0,9,0,0,9,0,0,0,9,0,0,10,0,0,0,24,0,0,24,0,0,0,11,0,0,25,0,0,0,12,0,0,12,0,0,0,26,0,0,27,0,0,0,13,0,0,13,0,0,0,28,0,0,28,0,0,0,29,0,0,30,0,0,0,14,0,0,14,0,0,0,15,0,0,15,0,0,0,16,0,0,16,0,0,0,33,0,0,34,0,0,0,17,0,0,17,0,0,0,35,0,0,35,0,0,0,36,0,0,37,0,0,0,18,0,0,18,0,0,0,38,0,0,38,0,0,0,39,0,0,40,0,0,0,19,0,0,41,0,0,0,31,0,0,31,0,0,0,42,0,0,43,0,0,0,20,0,0,20,0,0,0,44,0,0,44,0,0,0,45,0,0,46,0,0,0,10,0,0,10,0,0,0,11,0,0,11,0,0,0,48,0,0,49,0,0,0,12,0,0,50,0,0,0,29,0,0,51,0,0,0,32,0,0,33,0,0,0,16,0,0,53,0,0,0,36,0,0,54,0,0,0,55,0,0,55,0,0,0,39,0,0,56,0,0,0,19,0,0,57,0,0,0,52,0,0,52,0,0,0,58,0,0,59,0,0,0,21,0,0,21,0,0,0,60,0,0,60,0,0,0,61,0,0,62,0,0,0,23,0,0,48,0,0,0,11,0,0,64,0,0,0,65,0,0,65,0,0,0,12,0,0,66,0,0,0,29,0,0,67,0,0,0,14,0,0,15,0,0,0,69,0,0,69,0,0,0,16,0,0,70,0,0,0,36,0,0,71,0,0,0,72,0,0,72,0,0,0,39,0,0,73,0,0,0,19,0,0,74,0,0,0,68,0,0,68,0,0,0,75,0,0,76,0,0,0,22,0,0,22,0,0,0,77,0,0,77,0,0,0,78,0,0,79,0,0,0,4,0,0,4,0,0,0,5,0,0,5,0,0,0,81,0,0,82,0,0,0,6,0,0,6,0,0,0,83,0,0,83,0,0,0,84,0,0,85,0,0,0,7,0,0,7,0,0,0,86,0,0,86,0,0,0,87,0,0,88,0,0,0,8,0,0,89,0,0,0,90,0,0,90,0,0,0,3,0,0,4,0,0,0,82,0,0,92,0,0,0,93,0,0,93,0,0,0,84,0,0,94,0,0,0,95,0,0,95,0,0,0,87,0,0,96,0,0,0,8,0,0,97,0,0,0,47,0,0,98,0,0,0,82,0,0,84,0,0,0,100,0,0,100,0,0,0,87,0,0,101,0,0,0,8,0,0,102,0,0,0,63,0,0,103,0,0,0,2,0,0,2,0,0,0,91,0,0,105,0,0,0,99,0,0,104,0,0,0,106,0,0,106,0,0,0,107,0,0,107,0,0,0,108,0,0,109,0,0,0,110,0,0,110,0,0,0,80,0,0,80,0,0,0,111,0,0,112,0,0,0,63,0,0,63,0,0,0,47,0,0,114,0,0,0,63,0,0,112,0,0,0,116,0,0,116,0,0,0,113,0,0,115,0,0,0,113,0,0,117,0,0,0,113,0,0,114,0,0,0,111,0,0,112,0,0,0,113,0,0,118,0,0,0,119,0,0,119,0,0,0,120,0,0,120]
def els : List Elem := (decode bytes).getD []
theorem wf : wellFormed 18 4 els = true := by decide +kernel

/-- one swap: latches s0 s1 s2, inputs x0 (isSell), x1..x6 (size), x7..x11 (age), x12..x17 (volume) -/
def run (s0 s1 s2 : Bool) (x : List Bool) := beat boolDom els 4 [s0, s1, s2] x

/-- the gates that see a latch or the direction, as a function of the wires that see neither -/
def core (x0 s0 s1 s2 w46 w62 w79 w91 w98 w103 : Bool) : List Bool × List Bool :=
  let w45 := !(s0 && s0)
  let w47 := !(w45 && w46)
  let w61 := !(s1 && s1)
  let w63 := !(w61 && w62)
  let w78 := !(s2 && s2)
  let w80 := !(w78 && w79)
  let w99 := !(w47 && w98)
  let w104 := !(w63 && w103)
  let w105 := !(x0 && x0)
  let w106 := !(w91 && w105)
  let w107 := !(w99 && w104)
  let w108 := !(w106 && w106)
  let w109 := !(w107 && w107)
  let w110 := !(w108 && w109)
  let w111 := !(w110 && w110)
  let w112 := !(w80 && w80)
  let w113 := !(w111 && w112)
  let w114 := !(w63 && w63)
  let w115 := !(w47 && w114)
  let w116 := !(w63 && w112)
  let w117 := !(w116 && w116)
  let w118 := !(w113 && w115)
  let w119 := !(w113 && w117)
  let w120 := !(w113 && w114)
  let w121 := !(w111 && w112)
  let w122 := !(w113 && w118)
  let w123 := !(w119 && w119)
  let w124 := !(w120 && w120)
  ([w47, w63, w80], [w121, w122, w123, w124])

theorem factors (s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) :
    ∃ w46 w62 w79 w91 w98 w103, run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17] = core x0 s0 s1 s2 w46 w62 w79 w91 w98 w103 := by
  let w := sig els [s0, s1, s2] [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17]
  refine ⟨w 46, w 62, w 79, w 91, w 98, w 103, ?_⟩
  have i0 : w 0 = false := (sig_const els _ _).1
  have i1 : w 1 = true := (sig_const els _ _).2
  have i2 : w 2 = x0 := sig_input els _ _ 0 (by simp)
  have h20 : w 20 = s0 :=
    sig_latch els _ _ 0 47 20 (by decide +kernel) (by simp)
  have h21 : w 21 = s1 :=
    sig_latch els _ _ 1 63 21 (by decide +kernel) (by simp)
  have h22 : w 22 = s2 :=
    sig_latch els _ _ 2 80 22 (by decide +kernel) (by simp)
  have h45 : w 45 = !(w 20 && w 20) :=
    sig_nand els _ _ 25 20 20 45 (by decide +kernel) (by simp) (by omega) (by omega)
  have h47 : w 47 = !(w 45 && w 46) :=
    sig_nand els _ _ 27 45 46 47 (by decide +kernel) (by simp) (by omega) (by omega)
  have h61 : w 61 = !(w 21 && w 21) :=
    sig_nand els _ _ 41 21 21 61 (by decide +kernel) (by simp) (by omega) (by omega)
  have h63 : w 63 = !(w 61 && w 62) :=
    sig_nand els _ _ 43 61 62 63 (by decide +kernel) (by simp) (by omega) (by omega)
  have h78 : w 78 = !(w 22 && w 22) :=
    sig_nand els _ _ 58 22 22 78 (by decide +kernel) (by simp) (by omega) (by omega)
  have h80 : w 80 = !(w 78 && w 79) :=
    sig_nand els _ _ 60 78 79 80 (by decide +kernel) (by simp) (by omega) (by omega)
  have h99 : w 99 = !(w 47 && w 98) :=
    sig_nand els _ _ 79 47 98 99 (by decide +kernel) (by simp) (by omega) (by omega)
  have h104 : w 104 = !(w 63 && w 103) :=
    sig_nand els _ _ 84 63 103 104 (by decide +kernel) (by simp) (by omega) (by omega)
  have h105 : w 105 = !(w 2 && w 2) :=
    sig_nand els _ _ 85 2 2 105 (by decide +kernel) (by simp) (by omega) (by omega)
  have h106 : w 106 = !(w 91 && w 105) :=
    sig_nand els _ _ 86 91 105 106 (by decide +kernel) (by simp) (by omega) (by omega)
  have h107 : w 107 = !(w 99 && w 104) :=
    sig_nand els _ _ 87 99 104 107 (by decide +kernel) (by simp) (by omega) (by omega)
  have h108 : w 108 = !(w 106 && w 106) :=
    sig_nand els _ _ 88 106 106 108 (by decide +kernel) (by simp) (by omega) (by omega)
  have h109 : w 109 = !(w 107 && w 107) :=
    sig_nand els _ _ 89 107 107 109 (by decide +kernel) (by simp) (by omega) (by omega)
  have h110 : w 110 = !(w 108 && w 109) :=
    sig_nand els _ _ 90 108 109 110 (by decide +kernel) (by simp) (by omega) (by omega)
  have h111 : w 111 = !(w 110 && w 110) :=
    sig_nand els _ _ 91 110 110 111 (by decide +kernel) (by simp) (by omega) (by omega)
  have h112 : w 112 = !(w 80 && w 80) :=
    sig_nand els _ _ 92 80 80 112 (by decide +kernel) (by simp) (by omega) (by omega)
  have h113 : w 113 = !(w 111 && w 112) :=
    sig_nand els _ _ 93 111 112 113 (by decide +kernel) (by simp) (by omega) (by omega)
  have h114 : w 114 = !(w 63 && w 63) :=
    sig_nand els _ _ 94 63 63 114 (by decide +kernel) (by simp) (by omega) (by omega)
  have h115 : w 115 = !(w 47 && w 114) :=
    sig_nand els _ _ 95 47 114 115 (by decide +kernel) (by simp) (by omega) (by omega)
  have h116 : w 116 = !(w 63 && w 112) :=
    sig_nand els _ _ 96 63 112 116 (by decide +kernel) (by simp) (by omega) (by omega)
  have h117 : w 117 = !(w 116 && w 116) :=
    sig_nand els _ _ 97 116 116 117 (by decide +kernel) (by simp) (by omega) (by omega)
  have h118 : w 118 = !(w 113 && w 115) :=
    sig_nand els _ _ 98 113 115 118 (by decide +kernel) (by simp) (by omega) (by omega)
  have h119 : w 119 = !(w 113 && w 117) :=
    sig_nand els _ _ 99 113 117 119 (by decide +kernel) (by simp) (by omega) (by omega)
  have h120 : w 120 = !(w 113 && w 114) :=
    sig_nand els _ _ 100 113 114 120 (by decide +kernel) (by simp) (by omega) (by omega)
  have h121 : w 121 = !(w 111 && w 112) :=
    sig_nand els _ _ 101 111 112 121 (by decide +kernel) (by simp) (by omega) (by omega)
  have h122 : w 122 = !(w 113 && w 118) :=
    sig_nand els _ _ 102 113 118 122 (by decide +kernel) (by simp) (by omega) (by omega)
  have h123 : w 123 = !(w 119 && w 119) :=
    sig_nand els _ _ 103 119 119 123 (by decide +kernel) (by simp) (by omega) (by omega)
  have h124 : w 124 = !(w 120 && w 120) :=
    sig_nand els _ _ 104 120 120 124 (by decide +kernel) (by simp) (by omega) (by omega)
  have shape : latchDs els = [47, 63, 80] ∧ els.length = 105 := by decide +kernel
  have out : run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17] =
      ([w 47, w 63, w 80], [w 121, w 122, w 123, w 124]) := by
    unfold run
    rw [(beat_sig els 4 _ _).mpr (by simp [shape.2]), shape.1, shape.2]
    rfl
  rw [out]
  simp only [core, h124, h123, h122, h121, h120, h119, h118, h117, h116, h115, h114, h113, h112, h111, h110, h109, h108, h107, h106, h105, h104, h99, h80, h78, h63, h61, h47, h45, h20, h21, h22, i0, i1, i2]

def feeBps : List Nat := [0, 25, 50, 100, 200, 300, 1000, 9000]
def allowed (r : List Bool × List Bool) : Bool := r.2.getD 0 false
def fee (r : List Bool × List Bool) : Nat :=
  feeBps.getD ((r.2.getD 1 false).toNat + 2 * (r.2.getD 2 false).toNat + 4 * (r.2.getD 3 false).toNat) 0
/-- the fee of the phase a swap leaves behind -/
def feeOf (n0 n1 n2 : Bool) : Nat :=
  fee ([], [true, !n0 || n1, n1 && !n2, !n1])

def Good (s0 s1 s2 : Bool) (r : List Bool × List Bool) : Prop :=
  ∃ n0 n1 n2, r.1 = [n0, n1, n2] ∧ (s0 → n0) ∧ (s1 → n1) ∧ (s2 → n2) ∧ (allowed r → fee r = feeOf n0 n1 n2)

theorem core_good (x0 s0 s1 s2 w46 w62 w79 w91 w98 w103 : Bool) :
    Good s0 s1 s2 (core x0 s0 s1 s2 w46 w62 w79 w91 w98 w103) := by
  refine ⟨_, _, _, rfl, ?_⟩
  revert x0 s0 s1 s2 w46 w62 w79 w91 w98 w103
  decide

theorem core_sell (s0 s1 s2 w46 w62 w79 w91 w98 w103 : Bool) :
    allowed (core true s0 s1 s2 w46 w62 w79 w91 w98 w103) = true := by
  revert s0 s1 s2 w46 w62 w79 w91 w98 w103
  decide

theorem feeOf_antitone : ∀ a b c a' b' c' : Bool, (a → a') → (b → b') → (c → c') → feeOf a' b' c' ≤ feeOf a b c := by
  decide

theorem good (s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) : Good s0 s1 s2 (run s0 s1 s2 [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17]) := by
  obtain ⟨w46, w62, w79, w91, w98, w103, h⟩ := factors s0 s1 s2 x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17
  rw [h]
  exact core_good ..

/-- a sell is never denied, in any state -/
theorem always_sell (s0 s1 s2 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) :
    allowed (run s0 s1 s2 [true, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17]) = true := by
  obtain ⟨w46, w62, w79, w91, w98, w103, h⟩ := factors s0 s1 s2 true x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17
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
