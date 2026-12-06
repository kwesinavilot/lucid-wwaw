// "For site owners": a check that loads a network's public files from this page, as another
// site's browser would. It sends nothing but GET requests for public files.
class OwnersPage {
  /**
   * Run the check on the address in the box.
   */
  static async check() {
    const out = document.getElementById("check-result");
    let url;
    try {
      url = new URL(document.getElementById("check-url").value.trim());
    } catch (error) {
      out.textContent = "Enter the full network address, such as https://example.com/my_network.";
      return;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      out.textContent = "Use an http or https address.";
      return;
    }
    const name = url.pathname.split("/").filter(Boolean).pop() || "";
    const folder = new URL("./", url).href;
    out.textContent = "Checking...";
    try {
      const manifestResponse = await fetch(new URL("agent-manifest.json", folder).href);
      if (!manifestResponse.ok) {
        out.textContent = `agent-manifest.json answered ${manifestResponse.status}.`;
        return;
      }
      const manifest = await manifestResponse.json();
      const listed = (manifest.networks || []).some((n) => n.name === name);
      if (!listed) {
        out.textContent = `The manifest loads, but it lists no network named ${name || "(none)"}.`;
        return;
      }
      const networkResponse = await fetch(new URL(`${name}.network.json`, folder).href);
      if (!networkResponse.ok) {
        out.textContent = `${name}.network.json answered ${networkResponse.status}.`;
        return;
      }
      const hasBridge = Boolean(manifest.actions && manifest.actions.bridge);
      out.textContent = `OK: the manifest and ${name}.network.json load from this page (CORS works).${hasBridge ? " It has an action bridge." : " It has no action bridge, so callers get no site tools."}`;
    } catch (error) {
      out.textContent = "The browser could not read the files. The server may be down, or it sends no Access-Control-Allow-Origin header on its public files.";
    }
  }

  /**
   * Fill in Lucid's own address and wire the button.
   */
  static init() {
    document.getElementById("check-url").value = new URL("lucid_agreement_review", location.href).href;
    document.getElementById("check-btn").addEventListener("click", OwnersPage.check);
  }
}

OwnersPage.init();
