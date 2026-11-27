import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../public/app-phase2.js", import.meta.url), "utf8");
const token = "a".repeat(64);
const older = "https://quiet-link.pages.dev/abCdeF23";
const newer = "https://quiet-link.pages.dev/ghJkmN34";

function setup(fetch) {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) {
      nodes.set(selector, {
        listeners: new Map(), dataset: {}, value: "", textContent: "", href: "", hidden: true,
        querySelector: node, addEventListener(name, listener) { this.listeners.set(name, listener); },
        classList: {add() {}, remove() {}}, focus() {}, replaceChildren() {}, scrollIntoView() {},
        removeAttribute(attr) { delete this[attr]; },
      });
    }
    return nodes.get(selector);
  };
  runInNewContext(source, { document: {querySelector:node}, navigator: {}, URL, fetch });
  node("#expiry").value = "3600";
  const submit = async value => {
    node("#long-url").value = value;
    await node("#shorten-form").listeners.get("submit")({preventDefault() {}});
  };
  const revoke = () => node("#confirm-revoke-button").listeners.get("click")();
  return {node, submit, revoke};
}

test("invalid input and a failed or incomplete API response keep the previous link and key", async () => {
  let calls = 0;
  const {node, submit, revoke} = setup(async (url, options) => {
    calls++;
    if (url === "/api/revoke") {
      assert.deepEqual(JSON.parse(options.body), {code:"abCdeF23", managementToken: token});
      return Response.json({revoked:true});
    }
    if (calls === 1) return Response.json({code:"abCdeF23", shortUrl:older, managementToken:token, expiresAt:null});
    if (calls === 2) return Response.json({error:"Temporary error"}, {status:503});
    return Response.json({code:"ghJkmN34"});
  });
  const preserved = () => {
    assert.equal(node("#result-panel").hidden, false);
    assert.equal(node("#short-url").href, older);
    assert.equal(node("#management-token").value, token);
  };
  await submit("https://flirtuu.pages.dev/");
  preserved();
  await submit("not-a-url");
  assert.match(node("#form-message").textContent, /Enter a full URL/);
  assert.equal(calls, 1);
  preserved();
  await submit("https://flirtuu.pages.dev/?to=Example");
  assert.match(node("#form-message").textContent, /Temporary error/);
  preserved();
  await submit("https://flirtuu.pages.dev/?to=Other");
  assert.match(node("#form-message").textContent, /incomplete response/);
  preserved();
  await revoke();
  assert.equal(node("#revoked-state").hidden, false);
});

test("creating and revoking do not overlap; successful creation replaces the result", async () => {
  let calls = 0;
  let finishCreate;
  const {node, submit, revoke} = setup(async () => {
    calls++;
    if (calls === 1) return Response.json({code:"abCdeF23", shortUrl:older, managementToken:token, expiresAt:null});
    return new Promise(resolve => { finishCreate = resolve; });
  });
  await submit("https://flirtuu.pages.dev/");
  const pending = submit("https://flirtuu.pages.dev/?to=New");
  await revoke();
  await submit("https://flirtuu.pages.dev/?to=Duplicate");
  assert.equal(calls, 2);
  assert.equal(node("#short-url").href, older);
  finishCreate(Response.json({code:"ghJkmN34", shortUrl:newer, managementToken:"b".repeat(64), expiresAt:null}));
  await pending;
  assert.equal(node("#short-url").href, newer);
  assert.equal(node("#management-token").value, "b".repeat(64));
  assert.equal(node("#submit-button").disabled, false);
});
