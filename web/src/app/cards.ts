// What the cards explain, step by step. Every card uses the same small network,
// and the steps follow what the engine does: the path sets DFS finds are what the cut
// algorithms start from, and so on. cards.test.ts checks the results against each other.

/// Chips in a row; a row may start with a label that ends in ":".
/// First character of a chip: "*" in work now, "+" kept, "-" dropped. "!3" is node 3 failing.
export type Board = string[][];
export type Frame = {
  /// Walked in order, in green; `also` are more green nodes; `out` fail.
  trail?: string;
  also?: string;
  out?: string;
  /// A tick or a cross before the text.
  good?: boolean;
  text: string;
  board?: Board;
};
export type Card = { title: string; what: string; frames: Frame[] };

export const NODES: Record<string, [number, number]> = { S: [22, 62], "1": [84, 24], "2": [84, 100], "3": [156, 24], "4": [156, 100], T: [218, 62] };
export const LINKS = ["S1", "S2", "13", "14", "24", "3T", "4T"];

const PATHS = ["S 1 3 T", "S 1 4 T", "S 2 4 T"];
const CLAUSES = ["1 or 3", "1 or 4", "2 or 4"];
const FOUND = ["+1 2", "+1 4", "+3 4"];
const NEED = "To cut S from T, every path must lose a node: one of these two, for each path.";
const DONE = "Three minimal cut sets. S and T are two more, each on its own.";

export const CARDS: Record<string, Card> = {
  paths: {
    title: "Minimal path set",
    what: "Nodes that connect S and T, with none to spare.",
    frames: [
      { trail: "S13T", good: true, text: "S, 1, 3 and T are enough." },
      { trail: "S24T", good: true, text: "So are S, 2, 4 and T." },
      { trail: "S13T", also: "4", good: false, text: "Not minimal: 4 is to spare." },
    ],
  },
  cuts: {
    title: "Minimal cut set",
    what: "Nodes that separate S and T when they all fail, with none to spare.",
    frames: [
      { out: "12", good: true, text: "Without 1 and 2, S is cut off from T." },
      { out: "34", good: true, text: "Without 3 and 4 as well." },
      { out: "124", good: false, text: "Not minimal: 1 with 2 or 4 is enough." },
    ],
  },
  dfs: {
    title: "DFS",
    what: "Walks from S, one node deeper each time, and turns back at a dead end or a detour.",
    frames: [
      { trail: "S13", text: "Go to the first neighbour, and on to its first one.", board: [[]] },
      { trail: "S13T", good: true, text: "T reached: a minimal path set.", board: [["*S 1 3 T"]] },
      { trail: "S14", text: "Back to 1, take its next neighbour.", board: [["S 1 3 T"]] },
      { trail: "S142", good: false, text: "2 is next to S, so this is a detour. Turn back.", board: [["S 1 3 T"]] },
      { trail: "S14T", good: true, text: "From 4 straight to T: the second one.", board: [["S 1 3 T", "*S 1 4 T"]] },
      { trail: "S24", text: "Back to S, take its other neighbour.", board: [["S 1 3 T", "S 1 4 T"]] },
      { trail: "S241", good: false, text: "1 is next to S: a detour again.", board: [["S 1 3 T", "S 1 4 T"]] },
      { trail: "S24T", good: true, text: "The third one, and no other way is left.", board: [["S 1 3 T", "S 1 4 T", "*S 2 4 T"]] },
    ],
  },
  decision_tree: {
    title: "Decision tree",
    what: "Splits the paths on the node most of them share, again and again, then multiplies the two sides.",
    frames: [
      { text: NEED, board: [CLAUSES] },
      { also: "1", text: "1 and 4 are on two paths each. Split on 1, the lower number.", board: [["*1 or 3", "*1 or 4", "2 or 4"]] },
      { text: "One side takes the path without 1, the other the paths with 1, after taking 1 out.", board: [["Without 1:", "2 or 4"], ["With 1:", "3", "4"]] },
      { text: "No node is shared any more, so each side can be multiplied out. On the second, 1 alone does it too.", board: [["Without 1:", "2", "4"], ["With 1:", "3 4", "1"]] },
      { text: "Join each one of the first side with each of the second. 2 3 4 goes, as 3 4 is enough.", board: [["1 2", "1 4", "3 4", "-2 3 4"]] },
      { out: "34", good: true, text: DONE, board: [FOUND] },
    ],
  },
  shannon: {
    title: "Shannon expansion",
    what: "Splits once, on the node most paths share: either it is in the cut set or it is not.",
    frames: [
      { text: NEED, board: [CLAUSES] },
      { also: "1", text: "1 and 4 are on two paths each. Split on 1, the lower number.", board: [["*1 or 3", "*1 or 4", "2 or 4"]] },
      { text: "Not in: every path must be cut elsewhere. In: only the path without 1 is left to cut.", board: [["1 not in:", "3", "4", "2 or 4"], ["1 in:", "1", "2 or 4"]] },
      { text: "Multiply out each side.", board: [["1 not in:", "3 4"], ["1 in:", "1 2", "1 4"]] },
      { out: "12", good: true, text: `Put both together. ${DONE}`, board: [FOUND] },
    ],
  },
  path_product: {
    title: "Path product",
    what: "Takes the paths one by one and keeps every way to cut all of them so far.",
    frames: [
      { text: NEED, board: [CLAUSES] },
      { trail: "S13T", text: "The first path is cut by 1 or by 3.", board: [["Path:", "*1 or 3"], ["Cuts:", "1", "3"]] },
      { trail: "S14T", text: "1 cuts the second path already. 3 needs 1 or 4 with it, but 1 3 goes, as 1 is enough.", board: [["Path:", "*1 or 4"], ["Cuts:", "1", "-1 3", "3 4"]] },
      { trail: "S24T", text: "3 4 cuts the third path already. 1 needs 2 or 4 with it.", board: [["Path:", "*2 or 4"], ["Cuts:", "1 2", "1 4", "3 4"]] },
      { out: "14", good: true, text: DONE, board: [FOUND] },
    ],
  },
  combination: {
    title: "Combination",
    what: "Tries every group of nodes, small ones first, and keeps those that cut every path.",
    frames: [
      { text: "No node is on every path, so one is never enough.", board: [["-1", "-2", "-3", "-4"]] },
      { out: "12", good: true, text: "Now two at a time. 1 and 2 cut every path.", board: [["+1 2", "1 3", "1 4", "2 3", "2 4", "3 4"]] },
      { out: "13", trail: "S24T", good: false, text: "1 and 3 leave a path.", board: [["+1 2", "-1 3", "1 4", "2 3", "2 4", "3 4"]] },
      { out: "14", good: true, text: "1 and 4 cut every path.", board: [["+1 2", "-1 3", "+1 4", "2 3", "2 4", "3 4"]] },
      { out: "23", trail: "S14T", good: false, text: "2 and 3 leave a path.", board: [["+1 2", "-1 3", "+1 4", "-2 3", "2 4", "3 4"]] },
      { out: "24", trail: "S13T", good: false, text: "2 and 4 leave a path.", board: [["+1 2", "-1 3", "+1 4", "-2 3", "-2 4", "3 4"]] },
      { out: "34", good: true, text: "3 and 4 cut every path.", board: [["+1 2", "-1 3", "+1 4", "-2 3", "-2 4", "+3 4"]] },
      { text: "Every group of three contains one of these, so none is minimal.", board: [["-1 2 3", "-1 2 4", "-1 3 4", "-2 3 4"]] },
      { out: "12", good: true, text: DONE, board: [FOUND] },
    ],
  },
  combination_bits: {
    title: "Combination (bits)",
    what: "The same search with two shortcuts: paths as bits, and known supersets dropped up front.",
    frames: [
      { text: "A bit for each path, 1 if the node is on it. The paths are S 1 3 T, S 1 4 T and S 2 4 T.", board: [["1:", "110"], ["2:", "001"], ["3:", "100"], ["4:", "011"]] },
      { out: "12", good: true, text: "Put the bits of 1 and 2 together: all ones, so every path is cut.", board: [["1:", "110"], ["2:", "001"], ["1 2:", "+111"]] },
      { out: "13", trail: "S24T", good: false, text: "1 and 3 leave a zero: the third path.", board: [["1:", "110"], ["3:", "100"], ["1 3:", "-110"]] },
      { text: "The same for the other pairs.", board: [["+1 2", "-1 3", "+1 4", "-2 3", "-2 4", "+3 4"]] },
      { text: "Before trying three, list the groups that contain a cut set found so far. Here that is all of them, so none is tried.", board: [["-1 2 3", "-1 2 4", "-1 3 4", "-2 3 4"]] },
      { out: "14", good: true, text: DONE, board: [FOUND] },
    ],
  },
  cut_disjoint: {
    title: "Cut disjoint",
    what: "Splits the cut sets into cases that never happen together, and adds them up to the unavailability.",
    frames: [
      { text: "The cut sets without S and T, with all their nodes failing. Two can happen at once, so they cannot be added yet.", board: [["!1 !2", "!1 !4", "!3 !4"]] },
      { out: "12", text: "The first stays as it is.", board: [["Case:", "*!1 !2"], ["To do:", "!1 !4", "!3 !4"]] },
      { out: "14", also: "2", text: "The second counts only when 2 works, or it would be the first case again.", board: [["Case:", "!1 !2"], ["To do:", "*!1 !4 2", "!3 !4"]] },
      { out: "34", also: "1", text: "The third counts when 1 works, or when 1 fails and 2 works.", board: [["Case:", "!1 !2"], ["To do:", "!1 !4 2", "*!3 !4 1", "*!3 !4 !1 2"]] },
      { text: "Next round: the last one lies inside the second case, so it goes.", board: [["Case:", "!1 !2", "*!1 !4 2"], ["To do:", "!3 !4 1", "-!3 !4 !1 2"]] },
      { text: "Now they add up. At p = 0.9 that makes an unavailability of 0.028.", board: [["!1 !2:", "0.010"], ["!1 !4 2:", "0.009"], ["!3 !4 1:", "0.009"]] },
      { good: true, text: "S and T must work too.", board: [["0.9 × 0.9 × (1 − 0.028) =", "+0.7873"]] },
    ],
  },
  path_disjoint: {
    title: "Path disjoint",
    what: "Splits the path sets into cases that never happen together, and adds them up to the availability.",
    frames: [
      { text: "Two paths can work at once, so their probabilities cannot be added yet.", board: [PATHS] },
      { trail: "S13T", text: "The first stays as it is.", board: [["Case:", "*S 1 3 T"], ["To do:", "S 1 4 T", "S 2 4 T"]] },
      { trail: "S14T", out: "3", text: "The second counts only when 3 fails, or it would be the first case again.", board: [["Case:", "S 1 3 T"], ["To do:", "*S 1 4 T !3", "S 2 4 T"]] },
      { trail: "S24T", out: "1", text: "The third counts when 1 fails, or when 1 works and 3 fails.", board: [["Case:", "S 1 3 T"], ["To do:", "S 1 4 T !3", "*S 2 4 T !1", "*S 2 4 T 1 !3"]] },
      { text: "Next round: the last one lies inside the second case, so it goes.", board: [["Case:", "S 1 3 T", "*S 1 4 T !3"], ["To do:", "S 2 4 T !1", "-S 2 4 T 1 !3"]] },
      { good: true, text: "Now they add up. At p = 0.9 that makes 0.7873.", board: [["S 1 3 T:", "0.6561"], ["S 1 4 T !3:", "0.0656"], ["S 2 4 T !1:", "0.0656"]] },
    ],
  },
  path_sdp: {
    title: "SDP",
    what: "Sum of disjoint products: a path counts only when every earlier path fails.",
    frames: [
      { text: "Sort the paths, short ones first.", board: [PATHS] },
      { trail: "S13T", text: "The first counts as it is.", board: [["*S 1 3 T"]] },
      { trail: "S14T", out: "3", text: "The second counts when the first fails. As 1 works here, 3 must fail.", board: [["S 1 3 T"], ["*S 1 4 T", "*not 3"]] },
      { trail: "S24T", text: "The third counts when both fail: not 1 and 3 together, and not 1.", board: [["S 1 3 T"], ["S 1 4 T", "not 3"], ["*S 2 4 T", "*not 1 3", "*not 1"]] },
      { trail: "S24T", out: "1", text: "Without 1 the other condition holds anyway, so it goes. Conditions that still share nodes would be split.", board: [["S 1 3 T"], ["S 1 4 T", "not 3"], ["S 2 4 T", "-not 1 3", "not 1"]] },
      { good: true, text: "Multiply each row and add them up. At p = 0.9 that makes 0.7873.", board: [["S 1 3 T:", "0.6561"], ["S 1 4 T, not 3:", "0.0656"], ["S 2 4 T, not 1:", "0.0656"]] },
    ],
  },
};
