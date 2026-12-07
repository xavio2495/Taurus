/-
  TAP-02 (Draft, 2026-10-04) netlist semantics in Lean 4 core (no Mathlib).
  NAND and LATCH only; REF is out of scope (it makes meaning depend on other circuits).


  One definition of a beat, generic over a value domain `Dom α`:
    * `boolDom`         : the TAP-02 §4 semantics on bits;
    * `sliceDom N`      : bit-sliced semantics, one Nat carries N independent input vectors
                          (lane x = bit x).  NAND = (2^N - 1) XOR (a AND b).
  `beat_hom` shows any NAND-homomorphism commutes with a beat; with h = testBit · x this
  says "lane x of the sliced run IS the Bool run on input vector x".  So one big-Nat
  computation, checked by the kernel with GMP-accelerated Nat ops, covers all 2^n inputs.
-/

namespace Tap02

/-- A decoded TAP-02 record (REF omitted). Signal numbering as in §2:
    0 = constant 0, 1 = constant 1, 2..2+nIn-1 = inputs, then one signal per element. -/
inductive Elem where
  | nand (a b : Nat)
  | latch (d : Nat)
deriving DecidableEq, Repr

/-- Decode the netlist bytes of §2 (big-endian u24 indices). `none` on bad opcode or truncation. -/
def decode : List Nat → Option (List Elem)
  | [] => some []
  | 0 :: a1 :: a2 :: a3 :: b1 :: b2 :: b3 :: rest =>
      (decode rest).map (Elem.nand (a1 * 65536 + a2 * 256 + a3) (b1 * 65536 + b2 * 256 + b3) :: ·)
  | 1 :: d1 :: d2 :: d3 :: rest =>
      (decode rest).map (Elem.latch (d1 * 65536 + d2 * 256 + d3) :: ·)
  | _ => none

/-- §3 well-formedness for NAND/LATCH netlists (conditions 1–5; REF-specific ones vacuous). -/
def wellFormed (nIn nOut : Nat) (els : List Elem) : Bool :=
  let S := 2 + nIn + els.length
  decide (nIn ≤ 65536) && decide (1 ≤ nOut) && decide (nOut ≤ 65536) &&
  decide (2 + nIn + nOut ≤ S) &&
  (els.zipIdx.all fun (e, i) => match e with
    | .nand a b => decide (a < 2 + nIn + i) && decide (b < 2 + nIn + i)
    | .latch d => decide (d < S))

structure Dom (α : Type) where
  z : α
  o : α
  nand : α → α → α

/-- Process one element. `st` = state from the previous beat; `k` = LATCHes seen so far. -/
def step1 {α} (D : Dom α) (st : List α) : List α × Nat → Elem → List α × Nat
  | (s, k), .nand a b => (s ++ [D.nand (s.getD a D.z) (s.getD b D.z)], k)
  | (s, k), .latch _  => (s ++ [st.getD k D.z], k + 1)

def latchDs : List Elem → List Nat
  | [] => []
  | .latch d :: es => d :: latchDs es
  | .nand _ _ :: es => latchDs es

/-- One beat, TAP-02 §4: returns (newState, outputs). Outputs are the last nOut signals. -/
def beat {α} (D : Dom α) (els : List Elem) (nOut : Nat) (st inp : List α) : List α × List α :=
  let s := (els.foldl (step1 D st) ([D.z, D.o] ++ inp, 0)).1
  ((latchDs els).map (fun d => s.getD d D.z), s.drop (s.length - nOut))

def boolDom : Dom Bool := ⟨false, true, fun a b => !(a && b)⟩

def sliceDom (N : Nat) : Dom Nat := ⟨0, 2 ^ N - 1, fun a b => (2 ^ N - 1) ^^^ (a &&& b)⟩

/-! ### Homomorphism lemma -/

structure Hom {α β} (D : Dom α) (E : Dom β) (h : α → β) : Prop where
  z : h D.z = E.z
  o : h D.o = E.o
  nand : ∀ a b, h (D.nand a b) = E.nand (h a) (h b)

theorem getD_map_hom {α β} (h : α → β) (l : List α) (i : Nat) (d : α) :
    (l.map h).getD i (h d) = h (l.getD i d) := by
  induction l generalizing i with
  | nil => simp
  | cons x xs ih => cases i <;> simp

theorem foldl_hom {α β} {D : Dom α} {E : Dom β} {h : α → β} (H : Hom D E h)
    (st : List α) (els : List Elem) (s : List α) (k : Nat) :
    let r := els.foldl (step1 D st) (s, k)
    els.foldl (step1 E (st.map h)) (s.map h, k) = (r.1.map h, r.2) := by
  induction els generalizing s k with
  | nil => simp
  | cons e es ih =>
    cases e with
    | nand a b =>
      simp only [List.foldl, step1]
      have := ih (s ++ [D.nand (s.getD a D.z) (s.getD b D.z)]) k
      rw [← this]; congr 2
      simp [List.map_append, ← H.z, H.nand]
    | latch d =>
      simp only [List.foldl, step1]
      have := ih (s ++ [st.getD k D.z]) (k + 1)
      rw [← this]; congr 2
      simp [List.map_append, ← H.z]

theorem beat_hom {α β} {D : Dom α} {E : Dom β} {h : α → β} (H : Hom D E h)
    (els : List Elem) (nOut : Nat) (st inp : List α) :
    beat E els nOut (st.map h) (inp.map h) =
      ((beat D els nOut st inp).1.map h, (beat D els nOut st inp).2.map h) := by
  unfold beat
  have := foldl_hom H st els ([D.z, D.o] ++ inp) 0
  simp only [List.map_append, List.map_cons, List.map_nil, H.z, H.o] at this
  simp only [this, List.map_map, List.length_map, List.map_drop]
  congr 1
  apply List.map_congr_left
  intro d _
  simp only [Function.comp, ← H.z, getD_map_hom]

/-! ### Bit-slicing: lane x of a Nat run is the Bool run on vector x -/

theorem slice_hom (N x : Nat) (hx : x < N) : Hom (sliceDom N) boolDom (fun v => v.testBit x) where
  z := by simp [sliceDom, boolDom]
  o := by simp [sliceDom, boolDom, hx]
  nand := by intro a b; simp [sliceDom, boolDom, hx]

/-- Truth table of f on lanes 0 .. 2^n - 1, built by doubling (depth n, so the kernel never
    recurses 2^n deep). -/
def tbl (f : Nat → Bool) : Nat → Nat
  | 0 => if f 0 then 1 else 0
  | n + 1 => tbl f n + 2 ^ (2 ^ n) * tbl (fun y => f (2 ^ n + y)) n

theorem tbl_lt (f : Nat → Bool) (n : Nat) : tbl f n < 2 ^ (2 ^ n) := by
  induction n generalizing f with
  | zero => simp only [tbl]; split <;> simp
  | succ n ih =>
    simp only [tbl]
    have hb := ih f
    have ha := ih (fun y => f (2 ^ n + y))
    have hM : 2 ^ (2 ^ (n + 1)) = 2 ^ (2 ^ n) * 2 ^ (2 ^ n) := by
      rw [Nat.pow_succ, Nat.pow_mul, Nat.pow_two]
    rw [hM]
    generalize tbl (fun y => f (2 ^ n + y)) n = a at *
    generalize tbl f n = b at *
    generalize 2 ^ (2 ^ n) = M at *
    have : M * a ≤ M * (M - 1) := Nat.mul_le_mul_left _ (by omega)
    have : M * (M - 1) = M * M - M := by rw [Nat.mul_sub_one]
    have : M ≤ M * M := Nat.le_mul_of_pos_left M (by omega)
    omega

theorem tbl_testBit (f : Nat → Bool) (n x : Nat) (hx : x < 2 ^ n) :
    (tbl f n).testBit x = f x := by
  induction n generalizing f x with
  | zero =>
    have : x = 0 := by simp at hx; omega
    subst this; simp only [tbl]; split <;> simp_all
  | succ n ih =>
    simp only [tbl]
    rw [Nat.add_comm, Nat.testBit_two_pow_mul_add _ (tbl_lt f n)]
    split
    · rename_i hlt; exact ih f x hlt
    · rename_i hge
      have hx' : x - 2 ^ n < 2 ^ n := by rw [Nat.pow_succ] at hx; omega
      rw [ih _ _ hx']
      congr 1; omega

/-- Input vector x as nIn bits, input i = bit i of x (TAP-02 §5 LSB-first packing). -/
def bitsOf (x n : Nat) : List Bool := (List.range n).map x.testBit

/-- Master bridge: if the sliced run over all 2^n input vectors equals the tables of `spec`,
    then for every x < 2^n the Bool beat returns bit j of spec x on output j. -/
theorem comb_correct (els : List Elem) (nIn nOut : Nat) (spec : Nat → Nat)
    (hcheck : (beat (sliceDom (2 ^ nIn)) els nOut []
                ((List.range nIn).map fun i => tbl (fun x => x.testBit i) nIn)).2
              = (List.range nOut).map fun j => tbl (fun x => (spec x).testBit j) nIn) :
    ∀ x, x < 2 ^ nIn →
      (beat boolDom els nOut [] (bitsOf x nIn)).2 = (List.range nOut).map (spec x).testBit := by
  intro x hx
  have H := slice_hom (2 ^ nIn) x hx
  have hb := beat_hom H els nOut [] ((List.range nIn).map fun i => tbl (fun x => x.testBit i) nIn)
  have hin : ((List.range nIn).map fun i => tbl (fun x => x.testBit i) nIn).map (fun v => v.testBit x)
      = bitsOf x nIn := by
    simp only [List.map_map, bitsOf]; apply List.map_congr_left; intro i _
    simp [Function.comp, tbl_testBit _ _ _ hx]
  rw [hin] at hb
  simp only [List.map_nil] at hb
  rw [hb, hcheck]
  simp only [List.map_map]; apply List.map_congr_left; intro j _
  simp [Function.comp, tbl_testBit _ _ _ hx]


/-! ### Closed-form input tables (no per-lane evaluation in the kernel) -/

/-- n tables over 2^n lanes; table i has bit x set iff bit i of x is set. -/
def inTabs : Nat → List Nat
  | 0 => []
  | n + 1 => (inTabs n).map (fun t => t + 2 ^ (2 ^ n) * t) ++ [(2 ^ (2 ^ n) - 1) * 2 ^ (2 ^ n)]

theorem dbl_lt {M a b : Nat} (ha : a < 2 ^ M) (hb : b < 2 ^ M) : b + 2 ^ M * a < 2 ^ (2 ^ 1 * M) := by
  have hM : 2 ^ (2 ^ 1 * M) = 2 ^ M * 2 ^ M := by rw [Nat.pow_one, Nat.two_mul, Nat.pow_add]
  rw [hM]; generalize 2 ^ M = K at *
  have : K * a ≤ K * (K - 1) := Nat.mul_le_mul_left _ (by omega)
  have : K * (K - 1) = K * K - K := by rw [Nat.mul_sub_one]
  have : K ≤ K * K := Nat.le_mul_of_pos_left K (by omega)
  omega

theorem inTabs_spec (n : Nat) :
    (∀ t ∈ inTabs n, t < 2 ^ (2 ^ n)) ∧
    ∀ x, x < 2 ^ n → (inTabs n).map (fun v => v.testBit x) = bitsOf x n := by
  induction n with
  | zero => simp [inTabs, bitsOf]
  | succ n ih =>
    obtain ⟨hlt, hbits⟩ := ih
    have hpow : 2 ^ (n + 1) = 2 ^ 1 * 2 ^ n := by rw [Nat.pow_succ, Nat.mul_comm, Nat.pow_one]
    constructor
    · intro t ht
      simp only [inTabs, List.mem_append, List.mem_map, List.mem_singleton] at ht
      rw [hpow]
      rcases ht with ⟨u, hu, rfl⟩ | rfl
      · exact dbl_lt (hlt u hu) (hlt u hu)
      · have := @dbl_lt (2 ^ n) (2 ^ (2 ^ n) - 1) 0 (by have := Nat.two_pow_pos (2 ^ n); omega) (Nat.two_pow_pos _)
        rw [Nat.mul_comm]; simpa using this
    · intro x hx
      have hsplit : bitsOf x (n + 1) = bitsOf x n ++ [x.testBit n] := by
        simp [bitsOf, List.range_succ]
      rw [hsplit]
      simp only [inTabs, List.map_append, List.map_map, List.map_cons, List.map_nil]
      have hlast : ((2 ^ (2 ^ n) - 1) * 2 ^ (2 ^ n)).testBit x = decide (2 ^ n ≤ x) := by
        rw [Nat.mul_comm, ← Nat.add_zero (2 ^ (2 ^ n) * _), Nat.testBit_two_pow_mul_add _ (Nat.two_pow_pos _)]
        split
        · simp; omega
        · rw [Nat.pow_succ] at hx; simp; omega
      by_cases hc : x < 2 ^ n
      · have e1 : (inTabs n).map ((fun v => v.testBit x) ∘ fun t => t + 2 ^ (2 ^ n) * t) = bitsOf x n := by
          rw [← hbits x hc]; apply List.map_congr_left; intro t ht
          simp only [Function.comp]
          rw [Nat.add_comm, Nat.testBit_two_pow_mul_add _ (hlt t ht)]
          have : x < 2 ^ n := hc
          simp [this]
        rw [e1, hlast, Nat.testBit_lt_two_pow hc]; simp; omega
      · obtain ⟨y, rfl⟩ : ∃ y, x = 2 ^ n + y := ⟨x - 2 ^ n, by omega⟩
        have hy : y < 2 ^ n := by rw [Nat.pow_succ] at hx; omega
        have e1 : (inTabs n).map ((fun v => v.testBit (2 ^ n + y)) ∘ fun t => t + 2 ^ (2 ^ n) * t) = bitsOf (2 ^ n + y) n := by
          have : bitsOf (2 ^ n + y) n = bitsOf y n := by
            simp only [bitsOf]; apply List.map_congr_left; intro i hi
            simp at hi; exact Nat.testBit_two_pow_add_gt hi y
          rw [this, ← hbits y hy]; apply List.map_congr_left; intro t ht
          simp only [Function.comp]
          rw [Nat.add_comm, Nat.testBit_two_pow_mul_add _ (hlt t ht)]
          have : ¬ (2 ^ n + y < 2 ^ n) := by omega
          simp only [this, ite_false]; congr 1; omega
        rw [e1, hlast, Nat.testBit_two_pow_add_eq, Nat.testBit_lt_two_pow hy]; simp

/-! ### Reference ripple-carry adder over any domain, proven to add -/

/-- 9-NAND full adder. Returns (sum, carry). -/
def fa {α} (D : Dom α) (a b c : α) : α × α :=
  let t1 := D.nand a b
  let x := D.nand (D.nand a t1) (D.nand b t1)
  let t4 := D.nand x c
  (D.nand (D.nand x t4) (D.nand c t4), D.nand t4 t1)

def rca {α} (D : Dom α) : List α → List α → α → List α
  | a :: as, b :: bs, c => (fa D a b c).1 :: rca D as bs (fa D a b c).2
  | _, _, c => [c]

theorem rca_hom {α β} {D : Dom α} {E : Dom β} {h : α → β} (H : Hom D E h) :
    ∀ (as bs : List α) (c : α), rca E (as.map h) (bs.map h) (h c) = (rca D as bs c).map h
  | a :: as, b :: bs, c => by
      simp only [List.map_cons, rca, fa, H.nand]; congr 1
      rw [← rca_hom H as bs]; simp [fa, H.nand]
  | [], _, c => by simp [rca]
  | _ :: _, [], c => by simp [rca]

/-- Little-endian value of a bit list. -/
def val : List Bool → Nat
  | [] => 0
  | b :: bs => b.toNat + 2 * val bs

theorem rca_val : ∀ (as bs : List Bool) (c : Bool), as.length = bs.length →
    val (rca boolDom as bs c) = val as + val bs + c.toNat
  | a :: as, b :: bs, c, h => by
      simp only [rca, val]
      have ih := rca_val as bs (fa boolDom a b c).2 (by simpa using h)
      rw [ih]
      have hfa : (fa boolDom a b c).1.toNat + 2 * (fa boolDom a b c).2.toNat = a.toNat + b.toNat + c.toNat := by
        cases a <;> cases b <;> cases c <;> rfl
      omega
  | [], [], c, _ => by simp [rca, val]
  | [], _ :: _, _, h => by simp at h
  | _ :: _, [], _, h => by simp at h

/-! ### Every bit list is some bitsOf -/

theorem bitsOf_succ (x n : Nat) : bitsOf x (n + 1) = x.testBit 0 :: bitsOf (x / 2) n := by
  simp only [bitsOf, List.range_succ_eq_map, List.map_cons, List.map_map]
  congr 1; apply List.map_congr_left; intro i _
  simp [Function.comp, Nat.testBit_succ]

theorem val_lt : ∀ l : List Bool, val l < 2 ^ l.length
  | [] => by simp [val]
  | b :: bs => by
      have := val_lt bs; simp only [val, List.length_cons, Nat.pow_succ]
      cases b <;> simp <;> omega

theorem bitsOf_val : ∀ l : List Bool, bitsOf (val l) l.length = l
  | [] => by simp [bitsOf]
  | b :: bs => by
      rw [List.length_cons, bitsOf_succ]
      have h0 : (val (b :: bs)).testBit 0 = b := by
        simp only [val]; cases b <;> simp [Nat.testBit_zero] <;> omega
      have h1 : val (b :: bs) / 2 = val bs := by simp only [val]; cases b <;> simp <;> omega
      rw [h0, h1, bitsOf_val bs]

/-- Width-w adder netlist (inputs a[0..w), b[0..w), cin; w+1 outputs) meets the textbook spec,
    from a single kernel-checked sliced equality over all 2^(2w+1) input vectors. -/
theorem adder_correct (w : Nat) (els : List Elem)
    (hcheck : (beat (sliceDom (2 ^ (2 * w + 1))) els (w + 1) [] (inTabs (2 * w + 1))).2 =
      rca (sliceDom (2 ^ (2 * w + 1))) ((inTabs (2 * w + 1)).take w) (((inTabs (2 * w + 1)).drop w).take w)
        ((inTabs (2 * w + 1)).getD (2 * w) 0)) :
    ∀ as bs : List Bool, ∀ c : Bool, as.length = w → bs.length = w →
      val (beat boolDom els (w + 1) [] (as ++ bs ++ [c])).2 = val as + val bs + c.toNat := by
  intro as bs c ha hb
  let l := as ++ bs ++ [c]
  have hl : l.length = 2 * w + 1 := by simp [l, ha, hb]; omega
  have hx : val l < 2 ^ (2 * w + 1) := hl ▸ val_lt l
  have H := slice_hom (2 ^ (2 * w + 1)) (val l) hx
  have hin : (inTabs (2 * w + 1)).map (fun v => v.testBit (val l)) = l := by
    rw [(inTabs_spec _).2 _ hx, ← hl, bitsOf_val]
  have hb' := beat_hom H els (w + 1) [] (inTabs (2 * w + 1))
  rw [hin] at hb'; simp only [List.map_nil] at hb'
  rw [show as ++ bs ++ [c] = l from rfl, hb', hcheck, ← rca_hom H]
  have e1 : ((inTabs (2 * w + 1)).take w).map (fun v => v.testBit (val l)) = as := by
    rw [List.map_take, hin]; simp [l, ha]
  have e2 : (((inTabs (2 * w + 1)).drop w).take w).map (fun v => v.testBit (val l)) = bs := by
    rw [List.map_take, List.map_drop, hin]; simp [l, ha, hb]
  have e3 : ((inTabs (2 * w + 1)).getD (2 * w) 0).testBit (val l) = c := by
    have := getD_map_hom (fun v : Nat => v.testBit (val l)) (inTabs (2 * w + 1)) (2 * w) 0
    rw [hin, Nat.zero_testBit] at this
    rw [← this]; simp only [l, List.getD_eq_getElem?_getD]
    rw [List.getElem?_append_right (by simp; omega)]
    have : 2 * w - (as ++ bs).length = 0 := by simp; omega
    rw [this]; rfl
  rw [e1, e2, e3]
  exact rca_val as bs c (by rw [ha, hb])


/-! ### Reference shift-and-add multiplier over any domain, proven to multiply -/

def andD {α} (D : Dom α) (a b : α) : α := D.nand (D.nand a b) (D.nand a b)

/-- ys + c (structural on ys). -/
def addR {α} (D : Dom α) : List α → α → List α
  | y :: ys, c => (fa D D.z y c).1 :: addR D ys (fa D D.z y c).2
  | [], c => [c]

/-- Adder for lists of any lengths (missing bits read as D.z); structural on xs so the kernel reduces it. -/
def addL {α} (D : Dom α) : List α → List α → α → List α
  | x :: xs, ys, c => (fa D x (ys.headD D.z) c).1 :: addL D xs ys.tail (fa D x (ys.headD D.z) c).2
  | [], ys, c => addR D ys c

def mulR {α} (D : Dom α) (as : List α) : List α → List α
  | [] => []
  | b :: bs => addL D (as.map (andD D · b)) (D.z :: mulR D as bs) D.z

theorem addR_hom {α β} {D : Dom α} {E : Dom β} {h : α → β} (H : Hom D E h) :
    ∀ (ys : List α) (c : α), addR E (ys.map h) (h c) = (addR D ys c).map h
  | y :: ys, c => by
      simp only [List.map_cons, addR, fa, H.nand, ← H.z]; congr 1; rw [← addR_hom H ys]; simp [fa, H.nand]
  | [], c => by simp [addR]

theorem headD_map {α β} (h : α → β) (l : List α) (d : α) : (l.map h).headD (h d) = h (l.headD d) := by
  cases l <;> rfl

theorem addL_hom {α β} {D : Dom α} {E : Dom β} {h : α → β} (H : Hom D E h) :
    ∀ (xs ys : List α) (c : α), addL E (xs.map h) (ys.map h) (h c) = (addL D xs ys c).map h
  | x :: xs, ys, c => by
      simp only [List.map_cons, addL, ← H.z, headD_map, ← List.map_tail]
      simp only [fa, H.nand]; congr 1; rw [← addL_hom H xs ys.tail]; simp [fa, H.nand]
  | [], ys, c => by simp [addL, addR_hom H]

theorem mulR_hom {α β} {D : Dom α} {E : Dom β} {h : α → β} (H : Hom D E h) (as : List α) :
    ∀ bs : List α, mulR E (as.map h) (bs.map h) = (mulR D as bs).map h
  | [] => by simp [mulR]
  | b :: bs => by
      simp only [List.map_cons, mulR]
      have e : List.map (fun x => andD E x (h b)) (List.map h as) = List.map h (List.map (fun x => andD D x b) as) := by
        simp [List.map_map, andD, H.nand]
      rw [mulR_hom H as bs, e, ← H.z, ← List.map_cons, ← addL_hom H]

theorem addR_val : ∀ (ys : List Bool) (c : Bool), val (addR boolDom ys c) = val ys + c.toNat
  | y :: ys, c => by
      simp only [addR, val]; rw [addR_val ys]
      have : (fa boolDom boolDom.z y c).1.toNat + 2 * (fa boolDom boolDom.z y c).2.toNat = y.toNat + c.toNat := by
        cases y <;> cases c <;> rfl
      omega
  | [], c => by simp [addR, val]

theorem val_head_tail (ys : List Bool) : val ys = (ys.headD false).toNat + 2 * val ys.tail := by
  cases ys <;> simp [val]

theorem addL_val : ∀ (xs ys : List Bool) (c : Bool),
    val (addL boolDom xs ys c) = val xs + val ys + c.toNat
  | x :: xs, ys, c => by
      simp only [addL, val]; rw [addL_val xs ys.tail, val_head_tail ys]
      have : (fa boolDom x (ys.headD boolDom.z) c).1.toNat + 2 * (fa boolDom x (ys.headD boolDom.z) c).2.toNat
          = x.toNat + (ys.headD false).toNat + c.toNat := by
        rw [show boolDom.z = false from rfl]; generalize ys.headD false = y
        cases x <;> cases y <;> cases c <;> rfl
      omega
  | [], ys, c => by simp [addL, addR_val, val]

theorem val_and (as : List Bool) (b : Bool) : val (as.map (andD boolDom · b)) = val as * b.toNat := by
  induction as with
  | nil => simp [val]
  | cons a as ih => cases a <;> cases b <;> simp_all [val, andD, boolDom, Nat.mul_add] <;> omega

theorem mulR_val (as : List Bool) : ∀ bs, val (mulR boolDom as bs) = val as * val bs
  | [] => by simp [mulR, val]
  | b :: bs => by
      simp only [mulR, addL_val, val_and, val]
      rw [mulR_val as bs]
      simp [boolDom, Nat.mul_add, Nat.mul_left_comm]

theorem val_append_zeros (l : List Bool) (k : Nat) : val (l ++ List.replicate k false) = val l := by
  induction l with
  | nil => induction k with
    | zero => rfl
    | succ k ih => simp [List.replicate_succ, val] at *; omega
  | cons b bs ih => simp [val, ih]

/-- Width-w multiplier netlist (a = inputs 0..w-1, b = inputs w..2w-1; nOut outputs) multiplies.
    The kernel check pads the outputs with k zero lanes, which also proves the high bits vanish. -/
theorem mult_correct (w nOut k : Nat) (els : List Elem)
    (hcheck : (beat (sliceDom (2 ^ (2 * w))) els nOut [] (inTabs (2 * w))).2 ++ List.replicate k 0 =
      mulR (sliceDom (2 ^ (2 * w))) ((inTabs (2 * w)).take w) (((inTabs (2 * w)).drop w).take w)) :
    ∀ as bs : List Bool, as.length = w → bs.length = w →
      val (beat boolDom els nOut [] (as ++ bs)).2 = val as * val bs := by
  intro as bs ha hb
  let l := as ++ bs
  have hl : l.length = 2 * w := by simp [l, ha, hb]; omega
  have hx : val l < 2 ^ (2 * w) := hl ▸ val_lt l
  have H := slice_hom (2 ^ (2 * w)) (val l) hx
  have hin : (inTabs (2 * w)).map (fun v => v.testBit (val l)) = l := by
    rw [(inTabs_spec _).2 _ hx, ← hl, bitsOf_val]
  have hb' := beat_hom H els nOut [] (inTabs (2 * w))
  rw [hin] at hb'; simp only [List.map_nil] at hb'
  have hc := congrArg (List.map (fun v : Nat => v.testBit (val l))) hcheck
  rw [List.map_append, List.map_replicate, Nat.zero_testBit, ← mulR_hom H] at hc
  have e1 : ((inTabs (2 * w)).take w).map (fun v => v.testBit (val l)) = as := by
    rw [List.map_take, hin]; simp [l, ha]
  have e2 : (((inTabs (2 * w)).drop w).take w).map (fun v => v.testBit (val l)) = bs := by
    rw [List.map_take, List.map_drop, hin]; simp [l, ha]; exact List.take_of_length_le (by omega)
  rw [e1, e2] at hc
  rw [show as ++ bs = l from rfl, hb', ← val_append_zeros _ k, hc, mulR_val]


/-! ### Fast evaluator for the kernel (reversed signal list, O(1) append), proven equal to `beat` -/

def getRev {α} (s : List α) (n i : Nat) (z : α) : α := if i < n then s.getD (n - 1 - i) z else z

def evalRev {α} (D : Dom α) : List Elem → List α → Nat → List α
  | [], s, _ => s
  | .nand a b :: es, s, n => evalRev D es (D.nand (getRev s n a D.z) (getRev s n b D.z) :: s) (n + 1)
  | .latch _ :: es, s, n => evalRev D es (D.z :: s) (n + 1)

def noLatch : List Elem → Bool
  | [] => true
  | .nand _ _ :: es => noLatch es
  | .latch _ :: _ => false

theorem getRev_reverse {α} (s : List α) (i : Nat) (z : α) : getRev s.reverse s.length i z = s.getD i z := by
  unfold getRev
  split
  · rename_i h
    simp only [List.getD_eq_getElem?_getD]
    rw [List.getElem?_reverse (by omega)]; congr 2; omega
  · rename_i h
    simp only [List.getD_eq_getElem?_getD]
    rw [List.getElem?_eq_none (by omega)]; rfl

theorem evalRev_fold {α} (D : Dom α) (st : List α) :
    ∀ (els : List Elem) (s : List α) (k : Nat), noLatch els = true →
      evalRev D els s.reverse s.length = ((els.foldl (step1 D st) (s, k)).1).reverse
  | [], s, k, _ => by simp [evalRev]
  | .nand a b :: es, s, k, h => by
      simp only [evalRev, List.foldl, step1, getRev_reverse]
      have := evalRev_fold D st es (s ++ [D.nand (s.getD a D.z) (s.getD b D.z)]) k (by simpa [noLatch] using h)
      simpa using this
  | .latch _ :: _, _, _, h => by simp [noLatch] at h

theorem beat_evalRev {α} (D : Dom α) (els : List Elem) (nOut : Nat) (inp : List α) (h : noLatch els = true) :
    (beat D els nOut [] inp).2 = ((evalRev D els (inp.reverse ++ [D.o, D.z]) (inp.length + 2)).take nOut).reverse := by
  have := evalRev_fold D [] els ([D.z, D.o] ++ inp) 0 h
  simp only [List.reverse_append, List.length_append] at this
  simp only [List.reverse_cons, List.reverse_nil, List.nil_append, List.cons_append, List.singleton_append] at this
  rw [show inp.length + 2 = [D.z, D.o].length + inp.length by simp; omega]
  rw [this, List.take_reverse, List.reverse_reverse]
  rfl

theorem inTabs_length (n : Nat) : (inTabs n).length = n := by
  induction n with
  | zero => rfl
  | succ n ih => simp [inTabs, ih]

/-! ### Rewiring invariance: symmetry ("no order dependence") and non-interference ("no sender dependence")
    `σ` lists, for each input position, which input to read instead; an index ≥ n reads constant 0.
    So σ = swap(a,b) states symmetry, and σ that points sender bits at n states the outputs ignore the sender. -/

def rewire {α} (σ : List Nat) (l : List α) (z : α) : List α := σ.map (l.getD · z)

theorem rewire_invariant (els : List Elem) (n nOut : Nat) (σ : List Nat)
    (hcheck : (beat (sliceDom (2 ^ n)) els nOut [] (inTabs n)).2 =
              (beat (sliceDom (2 ^ n)) els nOut [] (rewire σ (inTabs n) 0)).2) :
    ∀ l : List Bool, l.length = n →
      (beat boolDom els nOut [] l).2 = (beat boolDom els nOut [] (rewire σ l false)).2 := by
  intro l hl
  have hx : val l < 2 ^ n := hl ▸ val_lt l
  have H := slice_hom (2 ^ n) (val l) hx
  have hin : (inTabs n).map (fun v => v.testBit (val l)) = l := by
    rw [(inTabs_spec _).2 _ hx, ← hl, bitsOf_val]
  have hσ : (rewire σ (inTabs n) 0).map (fun v => v.testBit (val l)) = rewire σ l false := by
    simp only [rewire, List.map_map]; apply List.map_congr_left; intro i _
    have key := getD_map_hom (fun v : Nat => v.testBit (val l)) (inTabs n) i 0
    rw [Nat.zero_testBit, hin] at key; exact key.symm
  have h1 := beat_hom H els nOut [] (inTabs n)
  have h2 := beat_hom H els nOut [] (rewire σ (inTabs n) 0)
  rw [hin] at h1; rw [hσ] at h2; simp only [List.map_nil] at h1 h2
  rw [h1, h2, hcheck]

/-! ### LATCH: transition properties and invariants of a sequential circuit
    `prop` is itself a netlist (1 output) over st ++ inp ++ newState ++ outputs.  One sliced beat over
    all 2^(nS+nIn) (state, input) pairs, then one sliced evaluation of `prop`, must give all ones. -/

def stepProp {α} (D : Dom α) (els prop : List Elem) (nS nOut : Nat) (stinp : List α) : List α :=
  let r := beat D els nOut (stinp.take nS) (stinp.drop nS)
  (beat D prop 1 [] (stinp ++ r.1 ++ r.2)).2

theorem stepProp_hom {α β} {D : Dom α} {E : Dom β} {h : α → β} (H : Hom D E h)
    (els prop : List Elem) (nS nOut : Nat) (l : List α) :
    stepProp E els prop nS nOut (l.map h) = (stepProp D els prop nS nOut l).map h := by
  simp only [stepProp]
  rw [← List.map_take, ← List.map_drop, beat_hom H]
  rw [show List.map h l ++ List.map h (beat D els nOut (List.take nS l) (List.drop nS l)).1 ++
        List.map h (beat D els nOut (List.take nS l) (List.drop nS l)).2 =
      List.map h (l ++ (beat D els nOut (List.take nS l) (List.drop nS l)).1 ++
        (beat D els nOut (List.take nS l) (List.drop nS l)).2) by simp]
  have := beat_hom H prop 1 [] (l ++ (beat D els nOut (List.take nS l) (List.drop nS l)).1 ++
        (beat D els nOut (List.take nS l) (List.drop nS l)).2)
  simp only [List.map_nil] at this
  rw [this]

theorem transition_holds (els prop : List Elem) (nS nIn nOut : Nat)
    (hcheck : stepProp (sliceDom (2 ^ (nS + nIn))) els prop nS nOut (inTabs (nS + nIn)) = [2 ^ (2 ^ (nS + nIn)) - 1]) :
    ∀ st inp : List Bool, st.length = nS → inp.length = nIn →
      stepProp boolDom els prop nS nOut (st ++ inp) = [true] := by
  intro st inp hs hi
  let l := st ++ inp
  have hl : l.length = nS + nIn := by simp [l, hs, hi]
  have hx : val l < 2 ^ (nS + nIn) := hl ▸ val_lt l
  have H := slice_hom (2 ^ (nS + nIn)) (val l) hx
  have hin : (inTabs (nS + nIn)).map (fun v => v.testBit (val l)) = l := by
    rw [(inTabs_spec _).2 _ hx, ← hl, bitsOf_val]
  have := stepProp_hom H els prop nS nOut (inTabs (nS + nIn))
  rw [hin, hcheck] at this
  rw [show st ++ inp = l from rfl, this]
  simp [hx]

/-- Run a sequential circuit over a list of input vectors from a start state; return the final state. -/
def run (els : List Elem) (nOut : Nat) : List Bool → List (List Bool) → List Bool
  | st, [] => st
  | st, i :: is => run els nOut (beat boolDom els nOut st i).1 is

theorem latchDs_length_noRef (els : List Elem) (nOut : Nat) (st inp : List Bool) :
    (beat boolDom els nOut st inp).1.length = (latchDs els).length := by simp [beat]

/-- Invariant induction: if `inv` holds initially and every transition preserves it (both as kernel
    checks), it holds after any number of beats with any inputs. -/
theorem invariant_forever (els : List Elem) (nOut : Nat) (inv : List Bool → Bool)
    (hpres : ∀ st i, st.length = (latchDs els).length → inv st = true → inv (beat boolDom els nOut st i).1 = true) :
    ∀ (is : List (List Bool)) (st : List Bool), st.length = (latchDs els).length → inv st = true →
      inv (run els nOut st is) = true
  | [], st, _, h => h
  | i :: is, st, hl, h => invariant_forever els nOut inv hpres is _ (latchDs_length_noRef els nOut st i) (hpres st i hl h)

/-- Bridge for combinational netlists via the fast kernel evaluator (added 2026-12-07, moonshot-runners). -/
theorem comb_correct_fast (els : List Elem) (nIn nOut : Nat) (spec : Nat → Nat) (nl : noLatch els = true)
    (hcheck : ((evalRev (sliceDom (2 ^ nIn)) els ((inTabs nIn).reverse ++ [(sliceDom (2 ^ nIn)).o, (sliceDom (2 ^ nIn)).z]) (nIn + 2)).take nOut).reverse
              = (List.range nOut).map fun j => tbl (fun x => (spec x).testBit j) nIn) :
    ∀ x, x < 2 ^ nIn →
      (beat boolDom els nOut [] (bitsOf x nIn)).2 = (List.range nOut).map (spec x).testBit := by
  intro x hx
  have H := slice_hom (2 ^ nIn) x hx
  have hb := beat_hom H els nOut [] (inTabs nIn)
  rw [(inTabs_spec nIn).2 x hx] at hb
  simp only [List.map_nil] at hb
  have e : (beat (sliceDom (2 ^ nIn)) els nOut [] (inTabs nIn)).2
      = (List.range nOut).map fun j => tbl (fun x => (spec x).testBit j) nIn := by
    rw [beat_evalRev _ _ _ _ nl, inTabs_length]; exact hcheck
  rw [hb, e]
  simp only [List.map_map]; apply List.map_congr_left; intro j _
  simp [Function.comp, tbl_testBit _ _ _ hx]

end Tap02
