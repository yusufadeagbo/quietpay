pragma circom 2.1.9;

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

// Proves: "I know the secret behind one of the pay codes in this payout",
// without saying which one.
template Claim(depth) {
    signal input secret;
    signal input siblings[depth];
    signal input sides[depth];

    signal input root;
    signal input nullifier;
    signal input payout;
    signal input recipient;

    // The pay code is Poseidon(secret), and it must be a leaf of the tree.
    component code = Poseidon(1);
    code.inputs[0] <== secret;

    component switches[depth];
    component nodes[depth];
    signal level[depth + 1];
    level[0] <== code.out;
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

    // One value per secret and payout. It stops a second claim, and it can't be
    // linked to the pay code or to the same person's claims in other payouts.
    component spent = Poseidon(2);
    spent.inputs[0] <== secret;
    spent.inputs[1] <== payout;
    nullifier === spent.out;

    // Ties the proof to one wallet, so whoever submits it can't redirect it.
    signal recipientSquare <== recipient * recipient;
}

component main {public [root, nullifier, payout, recipient]} = Claim(8);
