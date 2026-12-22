import { describe, it, test } from "node:test";
import assert from "node:assert/strict";
import { checkDiff } from "../src/fix/guard.ts";

describe("checkDiff", () => {
  it("rejects empty diff", () => {
    const result = checkDiff("", []);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("empty")));
  });

  it("rejects flaky() marker", () => {
    const diff = `
diff --git a/test.py b/test.py
@@ test_x:
+@pytest.mark.flaky()
def test_x():
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("flaky(")));
  });

  it("rejects rerun marker", () => {
    const diff = `
diff --git a/test.py b/test.py
+    # rerun this test on failure
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("rerun")));
  });

  it("rejects pytest.mark.flaky", () => {
    const diff = `
+@pytest.mark.flaky
def test_x():
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("pytest.mark.flaky")));
  });

  it("rejects @retry decorator", () => {
    const diff = `
+@retry()
def test_x():
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("@retry")));
  });

  it("rejects time.sleep()", () => {
    const diff = `
+    time.sleep(1)
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("time.sleep")));
  });

  it("rejects pytest.mark.skip", () => {
    const diff = `
+@pytest.mark.skip
def test_x():
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("pytest.mark.skip")));
  });

  it("rejects pytest.skip()", () => {
    const diff = `
+    pytest.skip("skipping")
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("pytest.skip")));
  });

  it("rejects xfail marker", () => {
    const diff = `
+@pytest.mark.xfail
def test_x():
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("xfail")));
  });

  it("rejects addopts changes", () => {
    const diff = `
+    addopts = -v
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("addopts")));
  });

  it("rejects removed test function without replacement", () => {
    const diff = `
diff --git a/test.py b/test.py
-def test_x():
-    assert True
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("test function")));
  });

  it("rejects removed assert without replacement", () => {
    const diff = `
diff --git a/test.py b/test.py
-    assert result == 42
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("assert")));
  });

  it("allows removed assert with replacement in same file", () => {
    const diff = `
diff --git a/test.py b/test.py
     assert result == 42
+    assert result == 100
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.ok(result.ok || !result.reasons.some(r => r.includes("assert")));
  });

  it("rejects .git edits", () => {
    const diff = `
diff --git a/.git/config b/.git/config
+[core]
+    bare = false
`;
    const result = checkDiff(diff, [".git/config"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes(".git")));
  });

  it("rejects CI config edits", () => {
    const diff = `
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
-jobs:
`;
    const result = checkDiff(diff, [".github/workflows/ci.yml"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes(".github")));
  });

  it("rejects lock file edits", () => {
    const diff = `
diff --git a/package-lock.json b/package-lock.json
+"foo": "1.0.0"
`;
    const result = checkDiff(diff, ["package-lock.json"]);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("lock")));
  });

  it("accepts valid diff", () => {
    const diff = `
diff --git a/test.py b/test.py
@@ test_abc:
     def test_abc():
+        result = func()
+        assert result == 42
`;
    const result = checkDiff(diff, ["test.py"]);
    assert.equal(result.ok, true);
    assert.equal(result.reasons.length, 0);
  });
});

test("accepts a new fixture on a test, refuses removing or renaming one", () => {
  const header = "diff --git a/tests/test_x.py b/tests/test_x.py\n--- a/tests/test_x.py\n+++ b/tests/test_x.py\n@@ -1,3 +1,3 @@\n";
  const files = ["tests/test_x.py"];
  const signature = header + "-def test_pdir_module(fake_tty):\n+def test_pdir_module(fake_tty, clean_cached_modules):\n     import m\n";
  assert.deepEqual(checkDiff(signature, files), { ok: true, reasons: [] });

  const removed = header + "-def test_a():\n-    pass\n+x = 1\n";
  assert.equal(checkDiff(removed, files).ok, false);

  const renamed = header + "-def test_a():\n+def test_b():\n     pass\n";
  assert.equal(checkDiff(renamed, files).ok, false);

  // two tests of the same name in different classes: dropping one is still caught
  const oneOfTwo = header + "-    def test_a(self):\n-    def test_a(self):\n+    def test_a(self, fixture):\n";
  assert.equal(checkDiff(oneOfTwo, files).ok, false);
});
