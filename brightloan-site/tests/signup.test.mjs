// The sign-up form's one write: it needs the visitor's confirmation, never fires on its own,
// and reports an unknown outcome on a timeout.
import assert from "node:assert/strict";
import test from "node:test";
import { Signup } from "../signup.js";

const GOOD = { name: "Ada Quillfeather", email: "ada@example.test", amount: "5000", accepted: true };

/**
 * A send function that counts its calls.
 *
 * :param behaviour: Optional function that returns the send's promise.
 * :return: {send, calls}.
 */
function spy(behaviour) {
  const calls = [];
  const send = (values) => {
    calls.push(values);
    return behaviour ? behaviour(values) : Promise.resolve({ reference: "DEMO-TEST01" });
  };
  return { send, calls };
}

/**
 * Checks of Signup.
 */
class SignupTest {
  /**
   * Every field is checked, and the terms box must be ticked by the visitor.
   */
  static testValidate() {
    assert.equal(Signup.validate(GOOD).ok, true);
    const bad = Signup.validate({ name: "", email: "nope", amount: "12", accepted: false });
    assert.deepEqual(Object.keys(bad.errors).sort(), ["accepted", "amount", "email", "name"]);
    assert.equal(Signup.validate({ ...GOOD, accepted: "true" }).ok, false, "only a real tick counts");
    assert.equal(Signup.validate({ ...GOOD, amount: "500.5" }).ok, false);
  }

  /**
   * An invalid form asks nothing and sends nothing.
   */
  static async testInvalidSendsNothing() {
    const { send, calls } = spy();
    let asked = 0;
    const outcome = await Signup.submit({ ...GOOD, accepted: false }, { send, confirm: async () => { asked += 1; return true; } });
    assert.equal(outcome.status, "invalid");
    assert.equal(asked, 0);
    assert.equal(calls.length, 0);
  }

  /**
   * Nothing is sent until the visitor confirms, and only a true answer counts.
   */
  static async testConfirmationIsRequired() {
    for (const answer of [false, undefined, null, "yes", 1]) {
      const { send, calls } = spy();
      const outcome = await Signup.submit(GOOD, { send, confirm: async () => answer });
      assert.equal(outcome.status, "declined", String(answer));
      assert.equal(calls.length, 0, `sent after the answer ${String(answer)}`);
    }
    const { send, calls } = spy();
    let shown = null;
    const outcome = await Signup.submit(GOOD, { send, confirm: async (details) => { shown = details; assert.equal(calls.length, 0, "sent before the answer"); return true; } });
    assert.equal(outcome.status, "submitted");
    assert.equal(calls.length, 1);
    assert.equal(outcome.reference, "DEMO-TEST01");
    assert.equal(shown["Name"], GOOD.name);
    assert.equal(shown["Loan amount"], "$5000");
    assert.match(shown["Can it be undone?"], /^No\./);
    assert.match(shown["Can it be undone?"], /cancellation fee/);
  }

  /**
   * A send that does not answer in time is "unknown", never success.
   */
  static async testTimeoutIsUnknown() {
    const { send } = spy(() => new Promise(() => {}));
    const outcome = await Signup.submit(GOOD, { send, confirm: async () => true, timeoutMs: 20 });
    assert.equal(outcome.status, "unknown");
    assert.match(outcome.message, /Unknown outcome/);
    assert.match(outcome.message, /may or may not have been sent/);
    assert.doesNotMatch(outcome.message, /Application sent/);
  }

  /**
   * A send that throws is also unknown, since the request may have gone out.
   */
  static async testErrorIsUnknown() {
    const { send } = spy(() => Promise.reject(new Error("socket closed")));
    const outcome = await Signup.submit(GOOD, { send, confirm: async () => true });
    assert.equal(outcome.status, "unknown");
  }

  /**
   * The demo backend answers with a made-up reference and makes no network call.
   */
  static async testDemoBackendIsLocal() {
    const original = globalThis.fetch;
    globalThis.fetch = () => assert.fail("the demo backend must not use the network");
    try {
      const outcome = await Signup.submit(GOOD, { confirm: async () => true });
      assert.equal(outcome.status, "submitted");
      assert.match(outcome.reference, /^DEMO-[A-Z0-9]+$/);
    } finally {
      globalThis.fetch = original;
    }
  }
}

test("validate checks every field and the visitor's own tick", SignupTest.testValidate);
test("an invalid form asks nothing and sends nothing", SignupTest.testInvalidSendsNothing);
test("nothing is sent without the visitor's confirmation", SignupTest.testConfirmationIsRequired);
test("a send that does not answer is an unknown outcome", SignupTest.testTimeoutIsUnknown);
test("a send that fails is an unknown outcome", SignupTest.testErrorIsUnknown);
test("the demo backend sends nothing over the network", SignupTest.testDemoBackendIsLocal);
