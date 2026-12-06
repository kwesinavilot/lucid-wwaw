// The sign-up form's rules, and its one write: submitting. Pure logic with no DOM, so tests
// can run it.
//
// Submitting cannot be undone, so it never happens on its own. submit() asks the visitor,
// through the confirm function the page gives it, and sends nothing unless the visitor
// says yes. The assistant has no action for this: it cannot tick the terms box or submit.
//
// This demo has no server. DemoBackend.send() stands in for one: it keeps nothing and
// sends nothing over the network. When a send does not answer within TIMEOUT_MS, the
// outcome is "unknown", never success, because the request may still have gone through.

/**
 * Stand-in for a lender's server. It makes up a reference and stores nothing.
 */
export class DemoBackend {
  /**
   * Pretend to send the application.
   *
   * :param values: {name, email, amount}. Not stored, not logged, not sent anywhere.
   * :return: A promise of {reference}.
   */
  static async send(values) {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    return { reference: `DEMO-${code}`, amount: values.amount };
  }
}

/**
 * Checks the form, asks the visitor and submits.
 */
export class Signup {
  /**
   * How long to wait for an answer before reporting an unknown outcome, in milliseconds.
   */
  static TIMEOUT_MS = 10000;

  /**
   * The loan amounts the demo accepts, in dollars.
   */
  static MIN_AMOUNT = 500;
  static MAX_AMOUNT = 25000;

  /**
   * Check the form values. Nothing is changed.
   *
   * :param values: {name, email, amount, accepted}.
   * :return: {ok, errors}, where errors maps a field name to a message.
   */
  static validate(values) {
    const errors = {};
    const name = String(values?.name ?? "").trim();
    const email = String(values?.email ?? "").trim();
    const amount = Number(String(values?.amount ?? "").trim());
    if (name.length < 2) {
      errors.name = "Enter your name.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = "Enter an email address, such as name@example.com.";
    }
    if (!Number.isInteger(amount) || amount < Signup.MIN_AMOUNT || amount > Signup.MAX_AMOUNT) {
      errors.amount = `Enter a whole number of dollars from ${Signup.MIN_AMOUNT} to ${Signup.MAX_AMOUNT}.`;
    }
    if (values?.accepted !== true) {
      errors.accepted = "Tick the box to say you accept the terms. Only you can do this.";
    }
    return { ok: Object.keys(errors).length === 0, errors };
  }

  /**
   * What the confirmation dialog shows: the details the visitor is about to send.
   *
   * :param values: {name, email, amount}.
   * :return: Details by label.
   */
  static details(values) {
    return {
      "Name": String(values.name).trim(),
      "Email": String(values.email).trim(),
      "Loan amount": `$${Number(values.amount)}`,
      "Terms": "You accept the Brightloan terms of service shown on this page.",
      "Can it be undone?": "No. After you confirm, the application is sent. Ending it later can cost a cancellation fee (section 6.3).",
    };
  }

  /**
   * Submit the form after the visitor confirms.
   *
   * :param values: {name, email, amount, accepted}.
   * :param options: {confirm, send, timeoutMs}. confirm(details) returns a promise of true
   *   only when the visitor chose to submit. send(values) sends the application.
   * :return: {status, message, reference?, errors?}. status is "invalid", "declined",
   *   "submitted" or "unknown".
   */
  static async submit(values, options) {
    const check = Signup.validate(values);
    if (!check.ok) {
      return { status: "invalid", message: "Check the form: some answers are missing.", errors: check.errors };
    }
    const confirmed = await options.confirm(Signup.details(values));
    if (confirmed !== true) {
      return { status: "declined", message: "Nothing was sent. You can change the form and submit again when you are ready." };
    }
    const send = options.send || DemoBackend.send;
    const timeoutMs = options.timeoutMs ?? Signup.TIMEOUT_MS;
    let timer = null;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve.bind(null, "timeout"), timeoutMs);
    });
    try {
      const outcome = await Promise.race([send({ name: values.name, email: values.email, amount: values.amount }), timeout]);
      if (outcome === "timeout") {
        return Signup.unknown();
      }
      return { status: "submitted", reference: outcome.reference, message: `Application sent. Your reference is ${outcome.reference}. This is a demo, so no loan exists.` };
    } catch (error) {
      return Signup.unknown();
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The answer when the send did not finish. It never says the application went through.
   *
   * :return: {status: "unknown", message}.
   */
  static unknown() {
    return {
      status: "unknown",
      message: "Unknown outcome: we did not get an answer, so the application may or may not have been sent. Do not submit it again until you have checked your email for a reference.",
    };
  }
}
