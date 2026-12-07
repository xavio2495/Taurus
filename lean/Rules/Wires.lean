import Tap02

/-! Reading a beat wire by wire, so a proof can name signals instead of expanding the netlist. -/
namespace Rules
open Tap02

def signals (els : List Elem) (st inp : List Bool) : List Bool :=
  (els.foldl (step1 boolDom st) ([false, true] ++ inp, 0)).1

def sig (els : List Elem) (st inp : List Bool) (i : Nat) : Bool := (signals els st inp).getD i false

theorem fold_extends (st : List Bool) (els : List Elem) (s : List Bool) (k : Nat) :
    ∃ t, (els.foldl (step1 boolDom st) (s, k)).1 = s ++ t ∧ t.length = els.length ∧
      (els.foldl (step1 boolDom st) (s, k)).2 = k + (latchDs els).length := by
  induction els generalizing s k with
  | nil => exact ⟨[], by simp [latchDs]⟩
  | cons e es ih =>
    cases e with
    | nand a b =>
      obtain ⟨t, h1, h2, h3⟩ := ih (s ++ [boolDom.nand (s.getD a boolDom.z) (s.getD b boolDom.z)]) k
      refine ⟨boolDom.nand (s.getD a boolDom.z) (s.getD b boolDom.z) :: t, ?_, by simp [h2], ?_⟩
      · simp only [List.foldl, step1]; rw [h1]; simp
      · simp only [List.foldl, step1, latchDs]; exact h3
    | latch d =>
      obtain ⟨t, h1, h2, h3⟩ := ih (s ++ [st.getD k boolDom.z]) (k + 1)
      refine ⟨st.getD k boolDom.z :: t, ?_, by simp [h2], ?_⟩
      · simp only [List.foldl, step1]; rw [h1]; simp
      · simp only [List.foldl, step1, latchDs, List.length_cons]; rw [h3]; omega

theorem getD_prefix (s t : List Bool) (i : Nat) (h : i < s.length) : (s ++ t).getD i false = s.getD i false := by
  simp [List.getD_eq_getElem?_getD, List.getElem?_append_left h]

def value (els : List Elem) (st : List Bool) (j : Nat) (pre : List Bool) : Elem → Bool
  | .nand a b => !(pre.getD a false && pre.getD b false)
  | .latch _ => st.getD (latchDs (els.take j)).length false

/-- the value of element j is decided by the signals before it -/
theorem sig_at (els : List Elem) (st inp : List Bool) (j : Nat) (e : Elem) (h : els[j]? = some e) :
    ∃ pre : List Bool, pre.length = 2 + inp.length + j ∧
      (∀ i, i < pre.length → sig els st inp i = pre.getD i false) ∧
      sig els st inp (2 + inp.length + j) =
        value els st j pre e := by
  obtain ⟨hj, he⟩ := List.getElem?_eq_some_iff.mp h
  have split : els = els.take j ++ e :: els.drop (j + 1) := by
    rw [← he, ← List.drop_eq_getElem_cons hj, List.take_append_drop]
  obtain ⟨t, h1, h2, h3⟩ := fold_extends st (els.take j) ([false, true] ++ inp) 0
  generalize hp : (els.take j).foldl (step1 boolDom st) ([false, true] ++ inp, 0) = p at h1 h3
  obtain ⟨pre, k⟩ := p
  simp only at h1 h3
  have len : pre.length = 2 + inp.length + j := by
    rw [h1]; simp [h2]; omega
  have all : ∃ v rest, signals els st inp = pre ++ v :: rest ∧
      v = value els st j pre e := by
    have : signals els st inp =
        ((els.drop (j + 1)).foldl (step1 boolDom st) (step1 boolDom st (pre, k) e)).1 := by
      unfold signals
      conv => lhs; rw [split]
      rw [List.foldl_append, List.foldl_cons, hp]
    cases e with
    | nand a b =>
      obtain ⟨r, hr, _, _⟩ := fold_extends st (els.drop (j + 1))
        (pre ++ [boolDom.nand (pre.getD a boolDom.z) (pre.getD b boolDom.z)]) k
      refine ⟨value els st j pre (.nand a b), r, ?_, rfl⟩
      rw [this]; simp only [step1]; rw [hr]; simp [boolDom, value]
    | latch d =>
      obtain ⟨r, hr, _, _⟩ := fold_extends st (els.drop (j + 1)) (pre ++ [st.getD k boolDom.z]) (k + 1)
      refine ⟨st.getD k false, r, ?_, ?_⟩
      · rw [this]; simp only [step1]; rw [hr]; simp [boolDom]
      · have : k = (latchDs (els.take j)).length := by omega
        simp [value, this]
  obtain ⟨v, rest, hs, hv⟩ := all
  refine ⟨pre, len, fun i hi => ?_, ?_⟩
  · unfold sig; rw [hs, getD_prefix _ _ _ hi]
  · unfold sig; rw [hs, ← len, ← hv]; simp [List.getD_eq_getElem?_getD]

theorem sig_nand (els : List Elem) (st inp : List Bool) (j a b i : Nat) (h : els[j]? = some (.nand a b))
    (hi : i = 2 + inp.length + j) (ha : a < i) (hb : b < i) :
    sig els st inp i = !(sig els st inp a && sig els st inp b) := by
  obtain ⟨pre, len, before, at_⟩ := sig_at els st inp j _ h
  rw [hi, at_, value, before a (by omega), before b (by omega)]

theorem sig_latch (els : List Elem) (st inp : List Bool) (j d i : Nat) (h : els[j]? = some (.latch d))
    (hi : i = 2 + inp.length + j) :
    sig els st inp i = st.getD (latchDs (els.take j)).length false := by
  obtain ⟨_, _, _, at_⟩ := sig_at els st inp j _ h
  rw [hi, at_, value]

theorem sig_input (els : List Elem) (st inp : List Bool) (i : Nat) (hi : i < inp.length) :
    sig els st inp (i + 2) = inp.getD i false := by
  obtain ⟨t, h1, _, _⟩ := fold_extends st els ([false, true] ++ inp) 0
  unfold sig signals
  rw [h1, getD_prefix _ _ _ (by simp; omega)]
  simp [List.getD_eq_getElem?_getD]

theorem sig_const (els : List Elem) (st inp : List Bool) :
    sig els st inp 0 = false ∧ sig els st inp 1 = true := by
  obtain ⟨t, h1, _, _⟩ := fold_extends st els ([false, true] ++ inp) 0
  unfold sig signals
  rw [h1]
  simp [List.getD_eq_getElem?_getD]

theorem beat_sig (els : List Elem) (nOut : Nat) (st inp : List Bool) :
    beat boolDom els nOut st inp =
      ((latchDs els).map (sig els st inp),
        (List.range nOut).map fun i => sig els st inp (2 + inp.length + els.length - nOut + i)) ↔
    nOut ≤ 2 + inp.length + els.length := by
  obtain ⟨t, h1, h2, _⟩ := fold_extends st els ([false, true] ++ inp) 0
  have len : (signals els st inp).length = 2 + inp.length + els.length := by
    unfold signals; rw [h1]; simp [h2]; omega
  have hb : beat boolDom els nOut st inp =
      ((latchDs els).map (sig els st inp), (signals els st inp).drop (2 + inp.length + els.length - nOut)) := by
    rw [← len]; rfl
  rw [hb]
  constructor
  · intro h
    have := congrArg (fun p => p.2.length) h
    simp [len] at this
    omega
  · intro h
    congr 1
    apply List.ext_getElem
    · simp [len]; omega
    · intro i h₁ h₂
      simp only [List.getElem_drop, List.getElem_map, List.getElem_range, sig, List.getD_eq_getElem?_getD]
      rw [List.getElem?_eq_getElem]
      rfl

end Rules
