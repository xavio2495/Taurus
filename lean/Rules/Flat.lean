import Tap02

/-! Generated. The two flat presets, schema 1. -/
namespace Rules
open Tap02

namespace FlatOnePercent
/-- 8 NAND, no LATCH, 56 bytes, netlist sha256 3a2b2a33bc53e3f1194b747b5385941ba5bf90c9e447c7b22fa3f3957f425620 -/
def bytes : List Nat := [0,0,0,1,0,0,1,0,0,0,1,0,0,1,0,0,0,1,0,0,1,0,0,0,0,0,0,0,0,0,0,20,0,0,20,0,0,0,21,0,0,21,0,0,0,22,0,0,22,0,0,0,23,0,0,23]
def els : List Elem := (decode bytes).getD []
theorem wf : wellFormed 18 4 els = true := by decide +kernel

/-- every swap is allowed at 100 basis points and there is no state, so a sell is never denied and the fee
    can never rise -/
theorem every_swap (x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) :
    beat boolDom els 4 [] [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17] = ([], [true, true, true, false]) := by
  rfl
#print axioms every_swap
end FlatOnePercent

namespace NoFee
/-- 8 NAND, no LATCH, 56 bytes, netlist sha256 20636b71b47ed3b2b32b20cfbb5b9ab3fa13a54eca3a5c59dbca7b5512c81d13 -/
def bytes : List Nat := [0,0,0,1,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,20,0,0,20,0,0,0,21,0,0,21,0,0,0,22,0,0,22,0,0,0,23,0,0,23]
def els : List Elem := (decode bytes).getD []
theorem wf : wellFormed 18 4 els = true := by decide +kernel

/-- every swap is allowed at 0 basis points and there is no state, so a sell is never denied and the fee
    can never rise -/
theorem every_swap (x0 x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16 x17 : Bool) :
    beat boolDom els 4 [] [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15, x16, x17] = ([], [true, false, false, false]) := by
  rfl
#print axioms every_swap
end NoFee

end Rules
