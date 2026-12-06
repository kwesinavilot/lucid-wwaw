// Generates fixtures/very-long.txt (over 60,000 characters, numbered sections).
// Usage: node fixtures/gen-very-long.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const filler = [
  "The parties agree to act in good faith when carrying out the obligations described in this section.",
  "Notices under this agreement must be given in writing and are treated as received two business days after posting.",
  "Headings are used for convenience only and do not change the meaning of any provision.",
  "If any provision is found to be unenforceable, the remaining provisions continue in full effect.",
  "Each party keeps its own records relating to the services for the period required by law.",
];
const out = ["Very Long Services Agreement", ""];
let n = 1;
while (out.join("\n").length < 65000) {
  out.push(`${n}. General provisions part ${n}`);
  for (let k = 0; k < 6; k++) out.push(filler[(n + k) % filler.length]);
  if (n === 40) out.push("The provider may renew this agreement automatically for successive twelve month terms unless you cancel in writing.");
  if (n === 5) out.push("An early termination fee equal to three months of charges applies if you end the agreement before the first year is over.");
  out.push("");
  n++;
}
const target = fileURLToPath(new URL("./very-long.txt", import.meta.url));
writeFileSync(target, out.join("\n"));
console.log(`wrote ${out.join("\n").length} chars, ${n - 1} sections`);
