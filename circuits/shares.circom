pragma circom 2.1.9;

include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/poseidon.circom";

// Swaps the pair when `s` is 1, so the path can go left or right.
template Switch() {
    signal input left;
    signal input right;
    signal input s;
    signal output out[2];

    s * (1 - s) === 0;
    signal delta <== (right - left) * s;
    out[0] <== left + delta;
    out[1] <== right - delta;
}

// Proves: "I know the secret behind one of the pay codes in this payout, and
// these are `take` of the shares it was given", without saying which code, how
// many shares it has in all, or which of them these are.
//
// `depth` is the levels above the leaves, `batch` the most shares in one claim,
// and `bits` limits the shares one person can have.
template Shares(depth, batch, bits) {
    signal input secret;
    signal input shares;
    signal input start;
    signal input siblings[depth];
    signal input sides[depth];

    signal input root;
    signal input payout;
    signal input recipient;
    signal input take;
    // 0 for a claim. 1 for a receipt, which can cover any number of shares but
    // shows only the first one's value. That makes it the same every time, so
    // one person can't look like several.
    signal input receipt;
    // One per share taken, then zeros.
    signal input nullifiers[batch];

    // A leaf is a pay code with its number of shares, so neither can be changed.
    component code = Poseidon(1);
    code.inputs[0] <== secret;
    component leaf = Poseidon(2);
    leaf.inputs[0] <== code.out;
    leaf.inputs[1] <== shares;

    component switches[depth];
    component nodes[depth];
    signal level[depth + 1];
    level[0] <== leaf.out;
    for (var i = 0; i < depth; i++) {
        switches[i] = Switch();
        switches[i].left <== level[i];
        switches[i].right <== siblings[i];
        switches[i].s <== sides[i];
        nodes[i] = Poseidon(2);
        nodes[i].inputs[0] <== switches[i].out[0];
        nodes[i].inputs[1] <== switches[i].out[1];
        level[i + 1] <== nodes[i].out;
    }
    root === level[depth];

    // start + take <= shares. All three parts are small, so nothing wraps around.
    component startBits = Num2Bits(bits);
    startBits.in <== start;
    component takeBits = Num2Bits(bits);
    takeBits.in <== take;
    component restBits = Num2Bits(bits);
    restBits.in <== shares - start - take;

    receipt * (1 - receipt) === 0;
    receipt * start === 0;

    // One value per share. It stops a second claim, and can't be linked to the
    // pay code or to the same person's other shares.
    component spent[batch];
    component taken[batch];
    signal shown[batch];
    for (var i = 0; i < batch; i++) {
        spent[i] = Poseidon(3);
        spent[i].inputs[0] <== secret;
        spent[i].inputs[1] <== payout;
        spent[i].inputs[2] <== start + i;
        taken[i] = LessThan(bits);
        taken[i].in[0] <== i;
        taken[i].in[1] <== take;
        shown[i] <== i == 0 ? taken[i].out : taken[i].out * (1 - receipt);
        nullifiers[i] === shown[i] * spent[i].out;
    }

    // Ties the proof to one wallet, so whoever submits it can't redirect it.
    signal recipientSquare <== recipient * recipient;
}

component main {public [root, payout, recipient, take, receipt, nullifiers]} = Shares(7, 8, 10);
