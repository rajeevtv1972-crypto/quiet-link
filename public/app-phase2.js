/* QuietLink Phase 2 asset build: 2026-10-16. Refresh this file by deploying the current main branch. */
const form = document.querySelector("#shorten-form");
const urlInput = document.querySelector("#long-url");
const expirySelect = document.querySelector("#expiry");
const customExpiry = document.querySelector("#custom-expiry");
const customDuration = document.querySelector("#custom-duration");
const customUnit = document.querySelector("#custom-unit");
const previewCheckbox = document.querySelector("#destination-preview");
const submitButton = document.querySelector("#submit-button");
const buttonLabel = submitButton.querySelector(".button-label");
const formMessage = document.querySelector("#form-message");
const resultPanel = document.querySelector("#result-panel");
const shortUrl = document.querySelector("#short-url");
const expirySummary = document.querySelector("#expiry-summary");
const copyButton = document.querySelector("#copy-button");
const shareButton = document.querySelector("#share-button");
const copyMessage = document.querySelector("#copy-message");
const qrContainer = document.querySelector("#qr-code");
const downloadQrButton = document.querySelector("#download-qr-button");
const managementControls = document.querySelector("#management-controls");
const managementTokenInput = document.querySelector("#management-token");
const copyManagementButton = document.querySelector("#copy-management-button");
const showManagementButton = document.querySelector("#show-management-button");
const revokeButton = document.querySelector("#revoke-button");
const revokeMessage = document.querySelector("#revoke-message");
const revokedState = document.querySelector("#revoked-state");
const revokeConfirmation = document.querySelector("#revoke-confirmation");
const confirmRevokeButton = document.querySelector("#confirm-revoke-button");
const cancelRevokeButton = document.querySelector("#cancel-revoke-button");

let activeCode = null;
let activeManagementToken = null;
let mutationPending = false;

document.querySelector("#year").textContent = new Date().getFullYear();

function setMessage(message) {
  formMessage.textContent = message;
  formMessage.hidden = !message;
}

function selectedExpirySeconds() {
  if (expirySelect.value === "never") return null;
  if (expirySelect.value !== "custom") return Number(expirySelect.value);

  const amount = Number(customDuration.value);
  if (!Number.isInteger(amount) || amount < 1 || amount > 365) {
    throw new Error("Choose a whole number between 1 and 365 for the custom duration.");
  }
  const seconds = amount * (customUnit.value === "days" ? 86400 : 3600);
  if (seconds < 3600 || seconds > 31536000) {
    throw new Error("Custom links must last from 1 hour to 365 days.");
  }
  return seconds;
}

function readableExpiry(expiresAt) {
  if (expiresAt === null) return "No expiry";
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return "Expiry selected";
  return "Expires " + date.toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit"
  });
}

function setBusy(isBusy) {
  submitButton.disabled = isBusy;
  buttonLabel.textContent = isBusy ? "Creating your link…" : "Create short link";
}

function fallbackCopy(text) {
  const temporary = document.createElement("textarea");
  temporary.value = text;
  temporary.setAttribute("readonly", "");
  temporary.style.position = "fixed";
  temporary.style.left = "-9999px";
  document.body.appendChild(temporary);
  temporary.select();
  const copied = document.execCommand("copy");
  temporary.remove();
  if (!copied) throw new Error("Copy was blocked by your browser. Select the text and copy it manually.");
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
  } else {
    fallbackCopy(text);
  }
}

function resetManagementState() {
  activeCode = null;
  activeManagementToken = null;
  managementTokenInput.value = "";
  managementTokenInput.type = "password";
  showManagementButton.textContent = "Show key";
  managementControls.hidden = false;
  revokedState.hidden = true;
  revokeConfirmation.hidden = true;
  revokeMessage.textContent = "";
  revokeButton.disabled = false;
  copyManagementButton.disabled = false;
  revokeButton.hidden = false;
}

function renderQr(shortLink) {
  qrContainer.replaceChildren();
  downloadQrButton.disabled = true;

  if (typeof QRCode !== "function") {
    qrContainer.textContent = "QR generation didn't load. Refresh the page or copy the short link.";
    return false;
  }

  try {
    new QRCode(qrContainer, {
      text: shortLink,
      width: 192,
      height: 192,
      colorDark: "#202840",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M
    });

    // QRCode.js creates its drawing synchronously. Check that visible output exists
    // before enabling the download action; don't report success on an empty panel.
    const drawing = qrContainer.querySelector("canvas, svg, img, table");
    if (!drawing) {
      qrContainer.textContent = "The QR image couldn't be drawn. You can still copy the short link.";
      return false;
    }

    qrContainer.dataset.ready = "true";
    downloadQrButton.disabled = false;
    return true;
  } catch {
    qrContainer.textContent = "The QR image couldn't be drawn. You can still copy the short link.";
    return false;
  }
}

expirySelect.addEventListener("change", () => {
  customExpiry.hidden = expirySelect.value !== "custom";
  if (expirySelect.value === "custom") customDuration.focus();
  setMessage("");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (mutationPending) return;
  setMessage("");

  const enteredUrl = urlInput.value.trim();
  if (!enteredUrl) {
    setMessage("Paste a URL to get started.");
    urlInput.focus();
    return;
  }

  let expiresInSeconds;
  try {
    expiresInSeconds = selectedExpirySeconds();
  } catch (error) {
    setMessage(error.message);
    customDuration.focus();
    return;
  }

  let parsed;
  try {
    parsed = new URL(enteredUrl);
  } catch {
    setMessage("Enter a full URL starting with https:// or http://.");
    urlInput.focus();
    return;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    setMessage("Only http:// and https:// links are supported.");
    urlInput.focus();
    return;
  }
  if (parsed.username || parsed.password) {
    setMessage("Remove any username or password from the URL before shortening it.");
    urlInput.focus();
    return;
  }

  mutationPending = true;
  setBusy(true);
  try {
    const response = await fetch("/api/shorten", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: enteredUrl,
        expiresInSeconds,
        preview: previewCheckbox.checked
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "We couldn't create that link. Please try again.");
    }

    if (!data.code || !data.shortUrl) {
      throw new Error("QuietLink returned an incomplete response. Please refresh the page and try again.");
    }
    // Replace the previous management key only when a new link was created.
    copyMessage.textContent = "";
    resetManagementState();
    activeCode = data.code;
    activeManagementToken = typeof data.managementToken === "string" && /^[a-f0-9]{64}$/i.test(data.managementToken)
      ? data.managementToken
      : null;
    shortUrl.href = data.shortUrl;
    shortUrl.textContent = data.shortUrl;
    shortUrl.classList.remove("revoked-link");
    expirySummary.textContent = readableExpiry(data.expiresAt);
    managementTokenInput.value = activeManagementToken || "";
    showManagementButton.hidden = !activeManagementToken;
    copyManagementButton.disabled = !activeManagementToken;
    revokeButton.disabled = !activeManagementToken;
    revokeButton.hidden = !activeManagementToken;
    renderQr(data.shortUrl);
    if (!activeManagementToken) {
      revokeMessage.textContent = "This deployment didn't return a management key. Refresh the page after the latest deployment finishes, then create a new link to enable revocation.";
    }
    resultPanel.hidden = false;
    copyButton.disabled = false;
    shareButton.disabled = false;
    resultPanel.scrollIntoView({ behavior: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  } catch (error) {
    setMessage(error.message || "Something went wrong. Please try again.");
  } finally {
    mutationPending = false;
    setBusy(false);
  }
});

copyButton.addEventListener("click", async () => {
  const value = shortUrl.href;
  try {
    await copyText(value);
    copyMessage.textContent = "Short link copied.";
  } catch (error) {
    copyMessage.textContent = error.message || "Copy failed. Please copy the link manually.";
  }
});

copyManagementButton.addEventListener("click", async () => {
  if (!activeManagementToken) return;
  try {
    await copyText(activeManagementToken);
    revokeMessage.textContent = "Management key copied. Save it somewhere safe.";
  } catch (error) {
    revokeMessage.textContent = error.message || "Copy failed. You can reveal and copy the key manually.";
  }
});

showManagementButton.addEventListener("click", () => {
  const willReveal = managementTokenInput.type === "password";
  managementTokenInput.type = willReveal ? "text" : "password";
  showManagementButton.textContent = willReveal ? "Hide key" : "Show key";
});

downloadQrButton.addEventListener("click", () => {
  const canvas = qrContainer.querySelector("canvas");
  const image = qrContainer.querySelector("img");
  let imageUrl = null;
  try {
    imageUrl = canvas ? canvas.toDataURL("image/png") : image?.src;
  } catch {
    imageUrl = null;
  }
  if (!imageUrl || !imageUrl.startsWith("data:image/")) {
    copyMessage.textContent = "The QR image isn't ready yet. Please try again.";
    return;
  }

  const download = document.createElement("a");
  download.href = imageUrl;
  download.download = "quietlink-qr.png";
  document.body.appendChild(download);
  download.click();
  download.remove();
  copyMessage.textContent = "QR code downloaded as PNG.";
});

revokeButton.addEventListener("click", () => {
  if (!activeCode || !activeManagementToken) {
    revokeMessage.textContent = "The management key is unavailable. Create a new link after the latest deployment is live.";
    return;
  }
  revokeConfirmation.hidden = false;
  revokeMessage.textContent = "Confirm below to permanently revoke this short link.";
  confirmRevokeButton.focus();
});

cancelRevokeButton.addEventListener("click", () => {
  revokeConfirmation.hidden = true;
  revokeMessage.textContent = "Revocation cancelled. Your short link is still active.";
  revokeButton.focus();
});

confirmRevokeButton.addEventListener("click", async () => {
  if (mutationPending) {
    revokeMessage.textContent = "Please wait for the current request to finish.";
    return;
  }
  if (!activeCode || !activeManagementToken) {
    revokeMessage.textContent = "The management key is unavailable. Create a new link after the latest deployment is live.";
    revokeConfirmation.hidden = true;
    return;
  }

  mutationPending = true;
  submitButton.disabled = true;
  confirmRevokeButton.disabled = true;
  cancelRevokeButton.disabled = true;
  revokeButton.disabled = true;
  revokeMessage.textContent = "Revoking link…";
  try {
    await revokeLink(activeCode, activeManagementToken);
    markActiveRevoked();
  } catch (error) {
    revokeMessage.textContent = error.message || "Revocation failed. Please try again.";
    revokeButton.disabled = false;
  } finally {
    mutationPending = false;
    submitButton.disabled = false;
    confirmRevokeButton.disabled = false;
    cancelRevokeButton.disabled = false;
  }
});

async function revokeLink(code, managementToken) {
  const response = await fetch("/api/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ code, managementToken })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) {
    throw new Error(data.error || "We couldn't revoke this link. Please try again.");
  }
}

function markActiveRevoked() {
  const priorUrl = shortUrl.textContent;
  shortUrl.removeAttribute("href");
  shortUrl.textContent = "Revoked: " + priorUrl;
  shortUrl.classList.add("revoked-link");
  copyButton.disabled = true;
  shareButton.disabled = true;
  downloadQrButton.disabled = true;
  qrContainer.replaceChildren();
  qrContainer.dataset.ready = "false";
  managementControls.hidden = true;
  revokeConfirmation.hidden = true;
  revokedState.hidden = false;
  revokeMessage.textContent = "Link revoked. Cloudflare KV deletion may take a short time to propagate.";
  activeCode = null;
  activeManagementToken = null;
  managementTokenInput.value = "";
}

function existingCode(value) {
  if (/^[A-Za-z0-9_-]{8}$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.origin !== location.origin || url.username || url.password) return null;
    return url.pathname.match(/^\/([A-Za-z0-9_-]{8})$/)?.[1] ?? null;
  } catch {
    return null;
  }
}

const existingDetails = document.querySelector("#existing-link");
const existingRevokeForm = document.querySelector("#existing-revoke-form");
const existingCodeInput = document.querySelector("#existing-code");
const existingKeyInput = document.querySelector("#existing-key");
const existingReview = document.querySelector("#existing-review");
const existingConfirmation = document.querySelector("#existing-confirmation");
const existingTarget = document.querySelector("#existing-target");
const existingStatus = document.querySelector("#existing-status");
const existingConfirm = document.querySelector("#existing-confirm");
const existingCancel = document.querySelector("#existing-cancel");
let reviewedCode = null;

function resetExistingReview() {
  reviewedCode = null;
  existingKeyInput.value = "";
  existingConfirmation.hidden = true;
  existingTarget.textContent = "";
  existingReview.disabled = existingCodeInput.disabled = existingKeyInput.disabled = false;
}

existingRevokeForm?.addEventListener("submit", event => {
  event.preventDefault();
  if (reviewedCode) return;
  if (mutationPending) {
    existingStatus.textContent = "Please wait for the current request to finish.";
    return;
  }
  const code = existingCode(existingCodeInput.value.trim());
  if (!code) {
    existingStatus.textContent = "Enter a QuietLink short URL from this site or its eight-character code.";
    existingCodeInput.focus();
    return;
  }
  if (!/^[a-f0-9]{64}$/i.test(existingKeyInput.value.trim())) {
    existingStatus.textContent = "Enter the complete private management key.";
    existingKeyInput.focus();
    return;
  }
  reviewedCode = code;
  existingTarget.textContent = "Permanently revoke " + location.origin + "/" + code + "? This cannot be undone.";
  existingStatus.textContent = "";
  existingReview.disabled = existingCodeInput.disabled = existingKeyInput.disabled = true;
  existingConfirmation.hidden = false;
  existingCancel.focus();
});

existingCancel?.addEventListener("click", () => {
  resetExistingReview();
  existingStatus.textContent = "Revocation cancelled. No request was sent.";
  existingKeyInput.focus();
});

existingDetails?.addEventListener("toggle", () => {
  if (!existingDetails.open) {
    resetExistingReview();
    existingStatus.textContent = "";
  }
});

if (existingRevokeForm) window.addEventListener("pagehide", resetExistingReview);

existingConfirm?.addEventListener("click", async () => {
  if (!reviewedCode) return;
  if (mutationPending) {
    existingStatus.textContent = "Please wait for the current request to finish.";
    return;
  }
  const code = reviewedCode;
  const key = existingKeyInput.value.trim();
  existingKeyInput.value = "";
  mutationPending = true;
  existingConfirm.disabled = existingCancel.disabled = submitButton.disabled = true;
  existingStatus.textContent = "Revoking link…";
  try {
    await revokeLink(code, key);
    if (activeCode === code) markActiveRevoked();
    if (existingDetails.open) existingStatus.textContent = "Link revoked. It can take a short time to stop redirecting everywhere.";
    existingCodeInput.value = "";
  } catch (error) {
    if (existingDetails.open) existingStatus.textContent = error.message || "Revocation failed. Please try again.";
  } finally {
    mutationPending = false;
    existingConfirm.disabled = existingCancel.disabled = submitButton.disabled = false;
    resetExistingReview();
    if (existingDetails.open) existingCodeInput.focus();
  }
});

shareButton.addEventListener("click", async () => {
  const value = shortUrl.href;
  if (navigator.share) {
    try {
      await navigator.share({ title: "A short link", url: value });
      copyMessage.textContent = "Share sheet opened.";
      return;
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
  }
  try {
    await copyText(value);
    copyMessage.textContent = "Link copied. Paste it into your message.";
  } catch (error) {
    copyMessage.textContent = error.message || "Sharing isn't available in this browser.";
  }
});